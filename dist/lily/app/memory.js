// Long-term memory: a short file the model writes about the user, plus the
// prompt that keeps it from growing without bound.
"use strict";

const MAX_CHARS = 1400;
const MAX_LINES = 24;

const SUMMARISE_PROMPT = [
  "你在维护一份关于用户的长期记忆，供桌宠以后聊天时参考。",
  "把「旧记忆」和「新对话」合并，只保留以后还用得上的事实：称呼、偏好、正在做的事、重要的人和日期、情绪与状态的长期线索。",
  "写成不超过 10 条短句，每条一行，以「- 」开头；不要写天气、寒暄、一次性的闲聊。",
  "只输出记忆正文，不要解释，不要标题。"
].join("\n");

function clamp(text) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_LINES);
  let out = lines.join("\n");
  if (out.length > MAX_CHARS) out = out.slice(0, MAX_CHARS);
  return out;
}

/** Messages for the summarising call: old memory plus the recent thread. */
function summariseMessages(existing, transcript, petName) {
  const old = String(existing || "").trim() || "（还没有）";
  const speaker = String(petName || "桌宠") + "：";
  const recent = transcript
    .map((m) => (m.role === "user" ? "用户：" : speaker) + m.content)
    .join("\n")
    .slice(-4000);
  return [
    { role: "system", content: SUMMARISE_PROMPT },
    { role: "user", content: `旧记忆：\n${old}\n\n新对话：\n${recent}\n\n请输出合并后的记忆。` }
  ];
}

module.exports = { clamp, summariseMessages, MAX_CHARS };
