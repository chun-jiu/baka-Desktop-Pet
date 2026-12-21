"use strict";

const logEl = document.getElementById("log");
const clearBtn = document.getElementById("clear");
const compressBtn = document.getElementById("compress");
const closeBtn = document.getElementById("close");
const statusEl = document.getElementById("status");

let petName = "桌宠";
let messages = [];
let clearPhase = 0;
let countdown = null;
let remaining = 0;

function fmtTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function setStatus(text) {
  statusEl.textContent = text || "";
}

function render() {
  logEl.textContent = "";
  if (messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "还没跟" + petName + "聊过几句呢。\n左键点一下" + petName + "，就能聊天啦。";
    logEl.append(empty);
    return;
  }
  for (const msg of messages) {
    const row = document.createElement("div");
    row.className = "row " + (msg.role === "user" ? "user" : "pet");

    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = (msg.role === "user" ? "你" : petName) + (msg.ts ? " · " + fmtTime(msg.ts) : "");

    const text = document.createElement("div");
    text.className = "text";
    text.textContent = msg.content;

    row.append(meta, text);
    logEl.append(row);
  }
  logEl.scrollTop = logEl.scrollHeight;
}

function resetClear() {
  clearTimeout(countdown);
  countdown = null;
  remaining = 0;
  clearPhase = 0;
  clearBtn.disabled = false;
  clearBtn.classList.remove("armed");
  clearBtn.textContent = "清空记录";
}

function startClearCooldown() {
  clearPhase = 1;
  remaining = 3;
  clearBtn.disabled = true;
  clearBtn.classList.remove("armed");
  clearBtn.textContent = "3 秒后可确认…";
  setStatus("冷静三秒，再点一次才会真清空。");
  const tick = () => {
    remaining -= 1;
    if (remaining > 0) {
      clearBtn.textContent = remaining + " 秒后可确认…";
      countdown = setTimeout(tick, 1000);
    } else {
      clearPhase = 2;
      clearBtn.disabled = false;
      clearBtn.classList.add("armed");
      clearBtn.textContent = "确认清空（不可撤销）";
      setStatus("再点一次，记录和上下文都会清空。");
    }
  };
  countdown = setTimeout(tick, 1000);
}

async function boot() {
  const state = await window.petHost.chatLog();
  petName = state.name || petName;
  messages = Array.isArray(state.messages) ? state.messages : [];
  render();
}

clearBtn.addEventListener("click", async () => {
  if (clearPhase === 0) return startClearCooldown();
  if (clearPhase !== 2) return;
  const result = await window.petHost.chatClear();
  if (result && result.ok) {
    messages = [];
    render();
    setStatus("记录和上下文已清空。");
  } else {
    setStatus("清空失败，稍后再试。");
  }
  resetClear();
});

compressBtn.addEventListener("click", async () => {
  if (!messages.length) {
    setStatus("还没有可以压缩的记录。");
    return;
  }
  compressBtn.disabled = true;
  setStatus("正在整理上下文…");
  try {
    const result = await window.petHost.chatCompress();
    if (!result || !result.ok) {
      setStatus("压缩失败：" + ((result && result.error) || "未知原因"));
      return;
    }
    const state = await window.petHost.chatLog();
    messages = Array.isArray(state.messages) ? state.messages : [];
    render();
    setStatus("已压缩：" + result.before + " 条 → " + result.after + " 条。");
  } catch (_) {
    setStatus("压缩失败，稍后再试。");
  } finally {
    compressBtn.disabled = false;
  }
});

closeBtn.addEventListener("click", () => window.petHost.closeChatLog());
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.petHost.closeChatLog();
});

boot().catch(() => {});
