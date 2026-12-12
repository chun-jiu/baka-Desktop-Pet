// The one-line box that opens under the pet.
//
// Enter sends and main hides the window; Esc dismisses. Holding the left button
// records a sentence, recognises it locally and sends it as text.
"use strict";

const boxEl = document.querySelector(".ask");
const inputEl = document.getElementById("q");
const sendEl = document.getElementById("send");


function send() {
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  window.petHost.askSend(text);
}


sendEl.addEventListener("click", send);

inputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    send();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {    window.petHost.askClose();
  }
});


window.petHost.onAskFocus(() => {
  inputEl.focus();
  inputEl.select();
});

window.petHost.onAskBusy(() => {
  inputEl.placeholder = "等我把上一句说完…";
  setTimeout(() => (inputEl.placeholder = "跟她说句话…（Enter 发送）"), 2200);
});

window.addEventListener("blur", () => {});

window.addEventListener("focus", () => inputEl.focus());

inputEl.focus();
