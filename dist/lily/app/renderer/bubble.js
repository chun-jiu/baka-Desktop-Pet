// Speech bubble — the pet's mouth.
//
// The third instance of the same shape of thing as the menu: a transparent
// frameless window whose size is decided by what the renderer draws, reported
// back to main before the window is shown so it never jumps. Two things differ,
// and both come from what a bubble is for. It is anchored to the pet rather
// than to the cursor, so main places it from the pet's bounds. And it never
// takes focus — main creates it non-activatable, like the pet itself — so it
// cannot be dismissed by blur the way the menu is; it goes away on its own
// timer, or when it is clicked.
//
// Answers are not dropped in whole: main sends the finished text and this page
// reveals it a character at a time, so the pet looks like it is typing.
"use strict";

// Must match the padding on <body> in bubble.css.
const PAD = 22;

const bubble = document.getElementById("bubble");
const tail = document.querySelector(".tail");
const textEl = document.getElementById("text");

let typing = null;

/**
 * Report the drawn size.
 *
 * Measured straight away rather than from a requestAnimationFrame: rAF does not
 * fire while the page is hidden, and this window is hidden every moment it is
 * not saying something. Reading a layout property flushes style and layout
 * synchronously, which is all the ordering that was ever needed here.
 *
 * Only width and height are reported, never a position: that is what makes it
 * safe to measure while the entrance transform is still on <body>.
 */
function reportSize() {
  const box = bubble.getBoundingClientRect();
  const tip = tail.getBoundingClientRect();
  const width = Math.max(box.right, tip.right) - Math.min(box.left, tip.left);
  const height = Math.max(box.bottom, tip.bottom) - Math.min(box.top, tip.top);
  window.petHost.bubbleSize({
    width: Math.ceil(width) + PAD * 2,
    height: Math.ceil(height) + PAD * 2
  });
}

function stopTyping() {
  if (typing && typing.timer) clearInterval(typing.timer);
  typing = null;
}

function tick() {
  if (!typing) return;
  const { target } = typing;
  if (typing.shown >= target.length) {
    if (typing.done) {
      clearInterval(typing.timer);
      typing.timer = null;
      reportSize();
      // 文字全部出现后，让主进程从现在开始重新计时。
      if (!typing.notified) {
        typing.notified = true;
        window.petHost.bubbleTyped();
      }
    }
    return;
  }
  // Far behind means a long answer arrived at once: catch up faster than a
  // person reads, then settle back to one character at a time.
  const behind = target.length - typing.shown;
  const step = behind > 120 ? 5 : behind > 40 ? 2 : 1;
  typing.shown = Math.min(target.length, typing.shown + step);
  textEl.textContent = target.slice(0, typing.shown);
  if (!typing.reported) typing.reported = 0;
  if (typing.shown - typing.reported >= 6 || typing.shown === target.length) {
    typing.reported = typing.shown;
    reportSize();
  }
}

window.petHost.onBubbleShow((msg) => {
  if (!msg || typeof msg.text !== "string") return;
  stopTyping();
  document.body.classList.remove("shown");
  document.documentElement.style.setProperty("--f", String(msg.scale || 1));
  textEl.textContent = msg.text;
  // The whole class list, not just the skin: styles that outline the bubble
  // change its border, and leaving a stale one behind would keep the old
  // outline's width in the measurement.
  bubble.className = "bubble skin-" + (msg.skin || "cirno");
  document.body.classList.toggle("below", msg.placement === "below");
  reportSize();
});

// The finished answer (or a "thinking" line) to reveal character by character.
window.petHost.onBubbleType((msg) => {
  if (!msg || typeof msg.text !== "string") return;
  if (!typing) {
    typing = { target: "", shown: 0, done: false, timer: null, reported: 0, notified: false };
  }
  const prevTarget = typing.target;
  typing.target = msg.text;
  typing.done = Boolean(msg.done);
  // Reset typing progress when switching from a status placeholder (e.g. "我查一下……")
  // to the actual reply so shorter replies never stay stuck on the old text.
  if (!msg.text.startsWith(prevTarget)) {
    typing.shown = 0;
    typing.reported = 0;
    textEl.textContent = "";
  }
  if (typing.target !== prevTarget || typing.shown < typing.target.length) {
    typing.notified = false;
  }
  if (!typing.timer) typing.timer = setInterval(tick, 26);
  tick();
});

// Main fades it in only after the window is on screen, so the entrance is never
// spent while it is still hidden.
window.petHost.onBubblePop(() => document.body.classList.add("shown"));

bubble.addEventListener("click", () => window.petHost.bubbleClick());

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.petHost.bubbleClick();
});

// Main may have loaded this window while there was nothing to say; tell it we
// are ready for text in case it already has some waiting.
window.petHost.bubbleReady();
