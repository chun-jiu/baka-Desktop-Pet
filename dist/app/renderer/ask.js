// The one-line box that opens under the pet.
//
// Enter sends and main hides the window; Esc dismisses. The other character
// automatically picks up the thread when online, so there is no chat-mode
// toggle to remember. The gear goes straight to settings.
"use strict";

const inputEl = document.getElementById("q");
const sendEl = document.getElementById("send");
const settingsEl = document.getElementById("settings");

let selfName = "她";
let peerName = "";
let peerOnline = false;

function refresh() {
  inputEl.placeholder = peerOnline && peerName
    ? "跟" + selfName + "说话…（" + peerName + "会接话）"
    : "跟" + selfName + "说话…";
}

function applyPeer(info) {
  selfName = (info && info.name) || selfName;
  peerName = (info && info.peer && info.peer.name) || "";
  peerOnline = Boolean(info && info.connected);
  document.title = "跟" + selfName + "说话";
  refresh();
}

function applyDuoState(state) {
  selfName = (state && state.self && state.self.name) || selfName;
  peerName = (state && state.peer && state.peer.name) || "";
  peerOnline = Boolean(state && state.connected);
  document.title = "跟" + selfName + "说话";
  refresh();
}

function send() {
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  window.petHost.askSend(text);
}

sendEl.addEventListener("click", send);

settingsEl.addEventListener("click", () => {
  window.petHost.askOpenSettings();
});

inputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    send();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.petHost.askClose();
});

window.petHost.onAskFocus(() => {
  inputEl.focus();
  inputEl.select();
});

window.petHost.onAskBusy(() => {
  inputEl.placeholder = "等我把上一句说完…";
  setTimeout(refresh, 2200);
});

window.petHost.onAskInfo((info) => applyPeer(info));
window.petHost.onDuoState((state) => applyDuoState(state));

window.addEventListener("focus", () => inputEl.focus());

refresh();
inputEl.focus();
