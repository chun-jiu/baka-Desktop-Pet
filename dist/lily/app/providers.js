// Model services the pet can talk to.
//
// Most entries are OpenAI-compatible base URLs that answer /chat/completions;
// Anthropic and Gemini use their native protocols.
"use strict";

const PROVIDERS = [
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    keyUrl: "https://platform.deepseek.com/api_keys",
    keyHint: "sk-…",
    model: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro"],
    note: "余额查询只支持 DeepSeek。"
  },
  {
    id: "qwen",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    keyUrl: "https://bailian.console.aliyun.com/",
    keyHint: "sk-…",
    model: "qwen3.8-flash",
    models: ["qwen3.8-flash", "qwen3.8-max", "qwen3.7-flash"]
  },
  {
    id: "kimi",
    label: "Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    keyUrl: "https://platform.kimi.com/console/api-keys",
    keyHint: "sk-…",
    model: "kimi-k3",
    models: ["kimi-k3"]
  },
  {
    id: "glm",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    keyHint: "…",
    model: "glm-5.3-flash",
    models: ["glm-5.3-flash", "glm-5.3", "glm-4.6v-flash"]
  },
  {
    id: "doubao",
    label: "豆包",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    keyUrl: "https://ark.volcengine.com/region:cn-beijing/apikey",
    keyHint: "…",
    model: "doubao-seed-2-1-lite-260915",
    models: ["doubao-seed-2-1-lite-260915", "doubao-seed-2-0-mini-260428"]
  },
  {
    id: "qianfan",
    label: "百度千帆",
    baseUrl: "https://qianfan.baidubce.com/v2",
    keyUrl: "https://console.bce.baidu.com/iam/#/iam/apikey/list",
    keyHint: "bce-v3/…",
    model: "glm-5.3-flash",
    models: ["glm-5.3-flash", "deepseek-v4.1-flash", "ernie-4.5-turbo-vl"]
  },
  {
    id: "anthropic",
    label: "Claude",
    baseUrl: "https://api.anthropic.com",
    protocol: "anthropic",
    keyUrl: "https://platform.claude.com/settings/keys",
    keyHint: "sk-ant-…",
    model: "claude-haiku-5-5",
    models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
    note: "走 Messages API，图片也能看。"
  },
  {
    id: "gemini",
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    protocol: "gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    keyHint: "AIza…",
    model: "gemini-4-hydrogen",
    models: ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.1-pro-preview"],
    note: "走 generateContent，图片也能看。"
  },
  {
    id: "custom",
    label: "自定义",
    baseUrl: "",
    keyUrl: "",
    keyHint: "该服务的 API Key",
    model: "",
    models: [],
    note: "填完整的 base 地址，例如 https://example.com/v1。"
  }
];

const DEFAULT_PROVIDER = "deepseek";

// Everything else speaks the OpenAI shape; only the two above differ.
for (const provider of PROVIDERS) {
  if (!provider.protocol) provider.protocol = "chat";
}

function byId(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

/** The URL requests go to: base + /chat/completions, tolerating a pasted full path. */
function endpoint(baseUrl) {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (/\/chat\/completions$/.test(base)) return base;
  return base ? base + "/chat/completions" : "";
}

module.exports = { PROVIDERS, DEFAULT_PROVIDER, byId, endpoint };
