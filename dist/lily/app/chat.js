// Model transport for the pet.
//
// Three request shapes, one conversation: OpenAI-compatible chat completions
// (most services), Anthropic's Messages API, and Gemini's generateContent. The
// conversation is kept in the OpenAI shape and converted per request, so the
// tool loop and the history do not care which service answers.
"use strict";

const { endpoint } = require("./providers");

const CHAT_URL = "https://api.deepseek.com/chat/completions";
const CHAT_MODEL = "deepseek-flash";
const MAX_ROUNDS = 3;

class ChatError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ChatError";
    this.status = status || 0;
  }
}

function httpMessage(status) {
  if (status === 401) return "API Key 无效或已过期，去设置里换一个";
  if (status === 402) return "余额不足，充值后再试";
  if (status === 403) return "这个 Key 没有权限，或者被服务商拦下了";
  if (status === 404) return "接口地址或模型名不对（HTTP 404）";
  if (status === 429) return "请求太频繁了，等几秒再说";
  if (status === 400) return "请求被拒绝，可能是模型名或内容不合规";
  if (status >= 500) return "服务暂时不可用，稍后再试";
  return `请求失败（HTTP ${status}）`;
}

function fail(status) {
  return new ChatError(httpMessage(status), status);
}

async function readJson(res) {
  const text = await res.text().catch(() => "");
  if (!res.ok) throw fail(res.status);
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new ChatError("服务返回的不是 JSON，可能地址填错了");
  }
}

// --- content helpers ------------------------------------------------------
function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part) => part && part.type === "text")
    .map((part) => part.text || "")
    .join("");
}

function dataUrlPart(url) {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(String(url || ""));
  return match ? { mime: match[1], data: match[2] } : null;
}

function parseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
}

function validateApiKey(apiKey) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey || /[^\x21-\x7e]/.test(cleanKey)) {
    throw new ChatError("API Key 格式不对（包含空白或非法字符）");
  }
  return cleanKey;
}

// --- OpenAI-compatible ----------------------------------------------------
async function chatComplete({ apiKey, baseUrl, model, messages, tools, maxTokens, signal }) {
  const cleanKey = validateApiKey(apiKey);
  const url = endpoint(baseUrl);
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new ChatError("接口地址格式不对，检查一下设置");
  }
  const body = { model, messages, stream: false, temperature: 1.0, max_tokens: maxTokens };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + cleanKey },
    body: JSON.stringify(body),
    signal
  });
  const data = await readJson(res);
  const message = (data && data.choices && data.choices[0] && data.choices[0].message) || {};
  const content = message.content;
  return {
    text: typeof content === "string" ? content : textOf(content),
    toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls : []
  };
}

// --- Anthropic Messages ---------------------------------------------------
function toAnthropicMessages(messages) {
  const system = [];
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks.slice() });
  };

  for (const message of messages) {
    if (!message) continue;
    if (message.role === "system") {
      const text = textOf(message.content);
      if (text) system.push(text);
      continue;
    }
    if (message.role === "tool") {
      push("user", [
        { type: "tool_result", tool_use_id: message.tool_call_id, content: String(message.content || "") }
      ]);
      continue;
    }
    const blocks = [];
    const content = message.content;
    if (typeof content === "string") {
      if (content.trim()) blocks.push({ type: "text", text: content });
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (!part) continue;
        if (part.type === "text" && part.text) blocks.push({ type: "text", text: part.text });
        if (part.type === "image_url" && part.image_url) {
          const image = dataUrlPart(part.image_url.url);
          if (image) blocks.push({ type: "image", source: { type: "base64", media_type: image.mime, data: image.data } });
        }
      }
    }
    if (message.role === "assistant") {
      for (const call of message.tool_calls || []) {
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.function.name,
          input: parseArgs(call.function.arguments)
        });
      }
      if (blocks.length === 0) blocks.push({ type: "text", text: "…" });
    }
    push(message.role === "assistant" ? "assistant" : "user", blocks);
  }
  if (out.length > 0 && out[0].role === "assistant") {
    out.unshift({ role: "user", content: [{ type: "text", text: "（继续对话）" }] });
  }
  return { system: system.join("\n\n"), messages: out };
}

async function anthropicComplete({ apiKey, baseUrl, model, messages, tools, maxTokens, signal }) {
  const cleanKey = validateApiKey(apiKey);
  const converted = toAnthropicMessages(messages);
  const body = {
    model,
    max_tokens: Math.max(1, maxTokens || 600),
    messages: converted.messages
  };
  if (converted.system) body.system = converted.system;
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools.map((tool) => ({
      name: tool.function.name,
      description: tool.function.description,
      input_schema: tool.function.parameters
    }));
  }

  const res = await fetch(String(baseUrl || "").replace(/\/+$/, "") + "/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cleanKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify(body),
    signal
  });
  const data = await readJson(res);
  const blocks = (data && Array.isArray(data.content) && data.content) || [];
  const text = blocks
    .filter((block) => block && block.type === "text")
    .map((block) => block.text || "")
    .join("");
  const toolCalls = blocks
    .filter((block) => block && block.type === "tool_use")
    .map((block) => ({
      id: block.id,
      type: "function",
      function: { name: block.name, arguments: JSON.stringify(block.input || {}) }
    }));
  return { text, toolCalls };
}

// --- Gemini generateContent -----------------------------------------------
function toGeminiContents(messages) {
  const system = [];
  const contents = [];
  const push = (role, parts) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts: parts.slice() });
  };
  for (const message of messages) {
    if (!message) continue;
    if (message.role === "system") {
      const text = textOf(message.content);
      if (text) system.push(text);
      continue;
    }
    if (message.role === "tool") {
      push("user", [
        {
          functionResponse: {
            name: message.tool_name || "tool",
            response: { content: String(message.content || "") }
          }
        }
      ]);
      continue;
    }
    const parts = [];
    const content = message.content;
    if (typeof content === "string") {
      if (content.trim()) parts.push({ text: content });
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (!part) continue;
        if (part.type === "text" && part.text) parts.push({ text: part.text });
        if (part.type === "image_url" && part.image_url) {
          const image = dataUrlPart(part.image_url.url);
          if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.data } });
        }
      }
    }
    if (message.role === "assistant") {
      for (const call of message.tool_calls || []) {
        parts.push({ functionCall: { name: call.function.name, args: parseArgs(call.function.arguments) } });
      }
    }
    if (parts.length === 0) parts.push({ text: "…" });
    push(message.role === "assistant" ? "model" : "user", parts);
  }
  if (contents.length > 0 && contents[0].role === "model") {
    contents.unshift({ role: "user", parts: [{ text: "（继续对话）" }] });
  }
  return { system, contents };
}

async function geminiComplete({ apiKey, baseUrl, model, messages, tools, maxTokens, signal }) {
  const cleanKey = validateApiKey(apiKey);
  const converted = toGeminiContents(messages);
  const body = {
    contents: converted.contents,
    generationConfig: { maxOutputTokens: Math.max(1, maxTokens || 600), temperature: 1.0 }
  };
  if (converted.system.length > 0) {
    body.systemInstruction = { parts: [{ text: converted.system.join("\n\n") }] };
  }
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((tool) => {
          const decl = {
            name: tool.function.name,
            description: tool.function.description
          };
          const params = tool.function.parameters;
          if (params && params.properties && Object.keys(params.properties).length > 0) {
            decl.parameters = params;
          }
          return decl;
        })
      }
    ];
  }

  const root = String(baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const url = root + "/models/" + encodeURIComponent(model) + ":generateContent";
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": cleanKey },
    body: JSON.stringify(body),
    signal
  });
  const data = await readJson(res);
  const candidate = data && data.candidates && data.candidates[0];
  const parts = (candidate && candidate.content && candidate.content.parts) || [];
  const text = parts.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
  let index = 0;
  const toolCalls = parts
    .filter((part) => part && part.functionCall)
    .map((part) => ({
      id: "call_" + index++,
      type: "function",
      function: { name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args || {}) }
    }));
  return { text, toolCalls };
}

async function complete({ protocol, apiKey, baseUrl, model, messages, tools, maxTokens = 600, signal }) {
  const args = { apiKey, baseUrl, model, messages, tools, maxTokens, signal };
  const run = protocol === "anthropic" ? anthropicComplete : protocol === "gemini" ? geminiComplete : chatComplete;
  try {
    return await run(args);
  } catch (err) {
    if (err && err.name === "AbortError") throw err;
    if (err instanceof ChatError) throw err;
    throw new ChatError("连不上这个服务，检查一下地址和网络");
  }
}

/**
 * Hold a conversation until the model answers without asking for a tool.
 *
 * onTool(name, args) must return the text the model should read. Failures are
 * handed back as an error string rather than thrown: a dead page is information
 * the model can work around.
 */
async function converse({
  protocol,
  apiKey,
  baseUrl,
  messages,
  tools,
  onTool,
  signal,
  maxRounds = MAX_ROUNDS,
  maxTokens = 600,
  model
}) {
  const working = messages.slice();

  for (let round = 0; round < maxRounds; round++) {
    const { text, toolCalls } = await complete({ protocol, apiKey, baseUrl, model, messages: working, tools, signal, maxTokens });
    if (toolCalls.length === 0) return text;

    working.push({ role: "assistant", content: text || "", tool_calls: toolCalls });
    for (const call of toolCalls) {
      const name = call.function && call.function.name;
      const args = parseArgs(call.function && call.function.arguments);
      let result;
      try {
        result = await onTool(name, args, signal);
      } catch (err) {
        result = "工具失败：" + ((err && err.message) || err);
      }
      working.push({
        role: "tool",
        tool_call_id: call.id,
        tool_name: name,
        content: String(result).slice(0, 4000)
      });
    }
  }

  const final = await complete({ protocol, apiKey, baseUrl, model, messages: working, signal, maxTokens });
  return final.text;
}

module.exports = { CHAT_URL, CHAT_MODEL, ChatError, complete, converse };
