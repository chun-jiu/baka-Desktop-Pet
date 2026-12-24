// 啥子桌宠 — pet window.
//
// The pet shows exactly one animation: whichever was picked last, looping. It
// does not fall back to anything afterwards, and there is no idle pose to
// return to — picking a reaction replaces what is on screen, and nothing
// changes it back on its own.
"use strict";

const IMG = document.getElementById("pet");
const ONCE_CANVAS = document.getElementById("pet-once");
const ONCE_CTX = ONCE_CANVAS.getContext("2d");
let onceState = null;
let onceToken = 0;

const PET_SIZE_PX = 220;
const MIN_SIZE_PX = 80;
const MAX_SIZE_PX = 640;
const ZOOM_STEP = 1.1;
const CLICK_MOVE_TOLERANCE = 6;
const DBLCLICK_MS = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let size = PET_SIZE_PX;
let currentName = null;
let needTrayIcon = false;
let animToken = 0;

// Bounded LRU cache of recent animations so hover/drag/idle transitions don't
// re-read and transfer 1-2 MB files over IPC every time.
const ANIM_CACHE_MAX = 10;
const animCache = new Map();
let activeUrl = null;

function cacheGet(key) {
  const entry = animCache.get(key);
  if (!entry) return null;
  animCache.delete(key);
  animCache.set(key, entry);
  return entry;
}

function cacheSet(key, entry) {
  if (animCache.has(key)) animCache.delete(key);
  animCache.set(key, entry);
  while (animCache.size > ANIM_CACHE_MAX) {
    const oldestKey = animCache.keys().next().value;
    const oldest = animCache.get(oldestKey);
    animCache.delete(oldestKey);
    if (oldest && oldest.url && oldest.url !== activeUrl) {
      URL.revokeObjectURL(oldest.url);
    }
  }
}

// ---------------------------------------------------------------------------
// Showing an animation
//
// Bytes come from the main process and are re-exposed as a blob: URL. Blob URLs
// inherit this document's origin, so drawing them keeps any canvas readable; a
// file:// page drawing a file:// image taints it.
//
// Each pick creates a new blob URL, and the previous one is revoked — but only
// after the new frame is on screen, because the <img> still points at the old
// URL while it is being replaced. Without this the pet, which runs for days,
// would retain several MB per animation picked.
// ---------------------------------------------------------------------------
let currentUrl = null;

function loadIntoDom(url) {
  return new Promise((resolve) => {
    const done = () => {
      IMG.removeEventListener("load", done);
      IMG.removeEventListener("error", done);
      resolve();
    };
    IMG.addEventListener("load", done);
    IMG.addEventListener("error", done);
    IMG.src = url;
  });
}

/** The blob type follows the file, so APNG/PNG/WebP reactions animate too. */
function mimeFor(name) {
  const file = String(name || "").toLowerCase();
  if (file.endsWith(".apng")) return "image/apng";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".webp")) return "image/webp";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  return "image/gif";
}

/** 探头这类"只该播一次"的表情，播完停在最后一帧。 */
function isPlayOnce(name) {
  return /^ANIM_Lurk/i.test(String(name || ""));
}

function stopOncePlayback() {
  ++onceToken;
  if (onceState) {
    clearTimeout(onceState.timer);
    try { onceState.decoder.close(); } catch (_) {}
    onceState = null;
  }
  ONCE_CANVAS.style.display = "none";
  IMG.style.opacity = "1";
}

/**
 * 用 ImageDecoder 逐帧画到 canvas 上，播完不再循环。
 *
 * canvas 盖在 IMG 上方且 pointer-events:none，所以拖拽/点击/滚轮仍然由
 * 下面的 IMG 接收；IMG 只是被设成透明，避免两层叠影。
 */
async function playOnce(bytes, type, myAnimToken) {
  stopOncePlayback();
  const token = ++onceToken;
  let decoder;
  try {
    decoder = new ImageDecoder({ data: bytes, type });
  } catch (_) {
    return false;
  }
  try {
    await decoder.tracks.ready;
  } catch (_) {
    try { decoder.close(); } catch (_) {}
    return false;
  }
  if (token !== onceToken || myAnimToken !== animToken) {
    try { decoder.close(); } catch (_) {}
    return false;
  }
  const track = decoder.tracks.selectedTrack;
  const count = track ? track.frameCount : 0;
  if (!count || count < 1) {
    try { decoder.close(); } catch (_) {}
    return false;
  }
  // 探头文件已经裁掉回位/缩回的尾巴，播到最后一帧就是探出来的姿势。
  const peak = count - 1;

  ONCE_CANVAS.width = 500;
  ONCE_CANVAS.height = 500;
  ONCE_CANVAS.style.display = "block";
  IMG.style.opacity = "0";
  onceState = { token, decoder, timer: null };

  const draw = async (index) => {
    if (!onceState || onceState.token !== token || myAnimToken !== animToken) return;
    let decoded;
    try {
      decoded = await decoder.decode({ frameIndex: index });
    } catch (_) {
      return;
    }
    const { image } = decoded;
    if (!onceState || onceState.token !== token || myAnimToken !== animToken) {
      if (typeof image.close === "function") image.close();
      return;
    }
    ONCE_CTX.clearRect(0, 0, 500, 500);
    ONCE_CTX.drawImage(image, 0, 0, 500, 500);
    // 表情包统一 25fps；不依赖 webp 里可能不准的逐帧时长。
    const delay = 40;
    if (typeof image.close === "function") image.close();
    const next = index + 1;
    if (next <= peak) {
      onceState.timer = setTimeout(() => {
        draw(next).catch(() => {});
      }, delay);
    } else {
      // 停在最后一帧后就把解码器关掉，只保留画布上的这一帧。
      try { decoder.close(); } catch (_) {}
      if (onceState && onceState.token === token) onceState = null;
    }
  };
  await draw(0);
  return true;
}

async function showAnimation(kind, a, b) {
  const token = ++animToken;
  const cacheKey = `${kind}:${a || ""}:${b || ""}`;
  let entry = cacheGet(cacheKey);
  if (!entry) {
    const bytes = await window.petHost.asset(kind, a, b);
    if (token !== animToken) return;
    if (!bytes || !bytes.length) return;
    entry = isPlayOnce(a) && kind === "reaction"
      ? { bytes, url: null }
      : { bytes: null, url: URL.createObjectURL(new Blob([bytes], { type: mimeFor(kind === "reaction" ? a : b) })) };
    cacheSet(cacheKey, entry);
  }
  if (token !== animToken) return;

  if (kind === "reaction") {
    currentName = a;
    window.__reactionName = a;
  }

  if (kind === "reaction" && isPlayOnce(a)) {
    const onceBytes = entry.bytes || (await window.petHost.asset(kind, a, b));
    if (token !== animToken || !onceBytes || !onceBytes.length) return;
    const played = await playOnce(onceBytes, mimeFor(a), token).catch(() => false);
    if (token !== animToken) return;
    if (played) return;
    stopOncePlayback();
    if (!entry.url) {
      entry.url = URL.createObjectURL(new Blob([onceBytes], { type: mimeFor(a) }));
    }
  }

  stopOncePlayback();
  const previous = activeUrl;
  activeUrl = entry.url;
  currentUrl = entry.url;
  await loadIntoDom(entry.url);
  if (token !== animToken) return;
  if (previous && previous !== activeUrl) {
    const stillCached = Array.from(animCache.values()).some((item) => item.url === previous);
    if (!stillCached) URL.revokeObjectURL(previous);
  }
  updateTrayIcon();
}

/** Show a specific animation from this character's reaction folder. */
function showReaction(name) {
  if (typeof name !== "string" || !name) return;
  showAnimation("reaction", name).catch(() => {});
}

// ---------------------------------------------------------------------------
// Hit area
//
// The whole window is the target: a square the size of the pet.
//
// An alpha hit test that follows the character's silhouette sounds smarter than
// it feels. GIF frames are mostly transparent, the character moves inside the
// frame as it animates, and the result is a pet you have to aim at. A
// predictable square is easier to hit.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Gestures
// ---------------------------------------------------------------------------
let dragging = false;
let dragMoved = 0;
let dragStarted = false;
let lastScreen = null;
let lastClickAt = 0;
let clickTimer = null;

IMG.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  window.petHost.pointerDown();
  dragging = true;
  dragMoved = 0;
  dragStarted = false;
  lastScreen = { x: e.screenX, y: e.screenY };
  IMG.classList.add("dragging");
  try {
    IMG.setPointerCapture(e.pointerId);
  } catch (_) {}
});

IMG.addEventListener("pointermove", (e) => {
  if (!dragging || !lastScreen) return;
  // screenX/Y are screen-relative, so they stay correct even though moving the
  // window also moves the pointer's client coordinates.
  const dx = e.screenX - lastScreen.x;
  const dy = e.screenY - lastScreen.y;
  lastScreen = { x: e.screenX, y: e.screenY };
  dragMoved += Math.abs(dx) + Math.abs(dy);
  // A press that moves is a carry, not a click: tell main so she can look
  // appropriately startled for as long as she is being held.
  if (!dragStarted && dragMoved > CLICK_MOVE_TOLERANCE) {
    dragStarted = true;
    window.petHost.dragState(true);
  }
  if (dx || dy) window.petHost.drag(dx, dy);
});

function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  lastScreen = null;
  IMG.classList.remove("dragging");
  if (dragStarted) {
    dragStarted = false;
    window.petHost.dragState(false);
  }
  try {
    IMG.releasePointerCapture(e.pointerId);
  } catch (_) {}

  // A press that barely moved is a click, not a drag. One click opens the
  // one-line box under the pet; two clicks in a row still reset the size, so the
  // single-click action waits long enough to know which it was.
  if (dragMoved <= CLICK_MOVE_TOLERANCE) {
    const now = Date.now();
    if (now - lastClickAt < DBLCLICK_MS) {
      clearTimeout(clickTimer);
      clickTimer = null;
      lastClickAt = 0;
      size = PET_SIZE_PX;
      window.petHost.resize(size);
    } else {
      lastClickAt = now;
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        clickTimer = null;
        window.petHost.petAsk();
      }, DBLCLICK_MS + 40);
    }
  }
}

IMG.addEventListener("pointerup", endDrag);
IMG.addEventListener("pointercancel", endDrag);

IMG.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (!e.deltaY) return;
    const next = Math.max(MIN_SIZE_PX, Math.min(MAX_SIZE_PX, size * (e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP)));
    if (Math.round(next) === Math.round(size)) return;
    size = next;
    window.petHost.resize(size);
  },
  { passive: false }
);

// Right-click opens the custom menu.
window.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  window.petHost.contextMenu();
});

// ---------------------------------------------------------------------------
// Tray icon
// ---------------------------------------------------------------------------
function updateTrayIcon() {
  if (!needTrayIcon) return;
  // Never overwrite a good icon with an undecoded (blank) frame.
  if (!IMG.complete || !IMG.naturalWidth) return;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const cx = c.getContext("2d");
    cx.drawImage(IMG, 0, 0, 32, 32);
    window.petHost.setTrayIcon(c.toDataURL("image/png"));
  } catch (_) {
    // Main keeps its current icon.
  }
}

// ---------------------------------------------------------------------------
// Commands from the menu, the tray and the picker
// ---------------------------------------------------------------------------
window.petHost.onExec((msg) => {
  if (!msg) return;
  switch (msg.cmd) {
    case "reaction":
      showReaction(msg.arg);
      break;
    default:
      break;
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  let started = false;
  for (let attempt = 0; attempt < 30 && !started; attempt++) {
    try {
      const cat = await window.petHost.catalog();
      if (Number.isFinite(cat.petSize)) size = cat.petSize;
      needTrayIcon = Boolean(cat.needTrayIcon);
      if (cat.current) {
        // Resume whatever was on screen last time, so the pet looks the same
        // after a restart as it did before one.
        await showAnimation("reaction", cat.current);
        started = true;
      } else if (cat.skins && cat.skins.length) {
        // Nothing picked yet: fall back to the first skin frame.
        await showAnimation("skin", cat.skins[0], "idleA");
        started = true;
      }
    } catch (_) {
      // Folders not readable yet; retry below.
    }
    if (!started) await sleep(1000);
  }

  if (!started) {
    const note = document.createElement("div");
    note.id = "fallback";
    note.textContent = "找不到素材";
    note.title = "请确认程序旁边有表情包文件夹";
    document.body.append(note);
  }
}

boot();
