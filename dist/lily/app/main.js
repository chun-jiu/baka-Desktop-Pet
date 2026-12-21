// 啥子桌宠 — main process.
//
// A standalone Windows desktop pet. No DSH, no server, no Node required on the
// target machine: assets are read from folders next to the executable.
//
// Network traffic is the optional DeepSeek balance check, which also polls on a
// timer once a key is saved — see BALANCE_POLL_MS — 一言, which is on by default
// and fetches from a public quote service every few minutes, and the
// conversation window, which sends what the user types to DeepSeek. The last two
// can be switched off; nothing else leaves the machine.
"use strict";

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  powerMonitor,
  nativeImage,
  Notification,
  dialog,
  safeStorage,
  shell,
  session
} = require("electron");
const path = require("node:path");
const os = require("node:os");
const fsp = require("node:fs/promises");
const { isPeakNow, dateKey } = require("./peak");
const i18n = require("./i18n");
const chat = require("./chat");
const voice = require("./voice");
const screens = require("./screen");
const memory = require("./memory");
const reactions = require("./reactions");
const web = require("./web");
const location = require("./location");
const providers = require("./providers");
const persona = require("./persona");
const schedule = require("./schedule");
const updater = require("./updater");
const fsSync = require("node:fs");
const { spawn } = require("node:child_process");
const characters = require("./characters");
const character = characters.self();
const { DuoService } = require("./duo");
const naturalVoice = require("./natural-voice");

const DEFAULT_SKIN = "默认";
// The reaction pack that ships with this build (next to the exe, not in the asar).
const REACTION_DIR = character.reactionDir;
const DEEPSEEK_BALANCE_URL = "https://api.deepseek.com/user/balance";

// The conversation window talks to the same service as the balance check, so a
// key already saved for that one is what makes this work. The persona itself
// lives in persona.js; config.persona may override parts of it.
// Fewer messages than the file keeps: the prompt only needs the recent thread,
// while the window shows the whole saved conversation.
const CHAT_PROMPT_MESSAGES = 20;
const CHAT_KEEP_MESSAGES = 80;

// Every answer ends with the mood it was written in; that tag picks the
// animation and is never shown or saved.
const MOOD_TAG = /<mood>\s*([^<]{1,12}?)\s*<\/mood>/g;
// Marks a transcript entry that came from looking at the screen rather than
// from the user typing. The renderer draws these as a chip.
const SCREEN_MARK = "（看了一眼你的屏幕）";
// How often the conversation is folded into the long-term memory file.
const MEMORY_SUMMARY_EVERY = 8;
// A mood animation gives way to the user's own pick after this long.

// The author's page, opened from the tip window. It lives here rather than in
// the renderer so that nothing running in a window can talk the shell into
// opening an address of its choosing.
const AUTHOR_URL = "https://space.bilibili.com/168791951?spm_id_from=333.1007.0.0";

// The pose the pet settles into when nothing has been picked yet. It is a
// reaction, not a skin frame: this build has no idle pose, so the startup image
// is just another action — picking something else replaces it and it is
// remembered.
const DEFAULT_REACTION = "ANIM_PNGTuber-Idle.webp";

// What the pet shows on launch, picked at random: waving in, peeking around
// the corner, or arriving with a sign / chopsticks / a spoon. See startGreeting.
const STARTUP_REACTIONS = ["Arrive", "Arrive-Chopstick", "Arrive-Spoon", "Lurk-1", "Salute-Energetic", "Yay"];

// Role -> source filename. Each skin is five GIFs with these names.
const ROLE_FILE = { idleA: "1.gif", thinking: "2.gif", idleB: "3.gif", output: "4.gif", done: "5.gif" };

const PET_SIZE_PX = 220;
const MIN_SIZE_PX = 80;
const MAX_SIZE_PX = 640;
const EDGE_MARGIN = 16;

// How often the pet's always-on-top level is re-applied. Windows can drop a
// topmost window out of the topmost band without clearing WS_EX_TOPMOST, and
// leaves nothing to poll for, so the demotion has to be undone blind — see
// holdPetOnTop. Short enough that losing the race reads as a flicker rather
// than as the pet having gone missing.
const TOPMOST_REASSERT_MS = 3000;

// 静默余额轮询：每半小时一次，只维持低余额提醒，不弹气泡。手动查询不受影响。
const BALANCE_POLL_MS = 30 * 60 * 1000;

// Speech bubble geometry. BUBBLE_PAD is the transparent margin bubble.css puts
// around the drawing so the glow is not clipped — main needs the same number to
// work out where inside the window the tail tip ended up.
const BUBBLE_PAD = 22;
const BUBBLE_GAP = 10; // space between the tail tip and the pet
// A / 一言 note is worth longer on screen than a status line: it is something
// to read rather than something to notice.
const BUBBLE_HOLD_MS = 5000;
const BUBBLE_HIDE_MS = 8000;
const BUBBLE_READ_MS = 12000;

const BUBBLE_STYLES = [
  { id: "cirno", label: "冰晶泡" },
  { id: "classic", label: "经典蓝" },
  { id: "dark", label: "深色玻璃" },
  { id: "comic", label: "漫画白泡" },
  { id: "candy", label: "糖果泡" }
];
const BUBBLE_STYLE_DEFAULT = "cirno";

// The first-run greeting: the pet waves and the bubble says hello for ten
// seconds, then the pet settles into its ordinary pose. Clicking the bubble
// ends it early. Both the delay and the duration are here so the two halves of
// the greeting cannot drift apart.
const GREETING_DELAY_MS = 1500;
const GREETING_MS = 10000;




// Keeps the config out of a Chinese-named directory: %APPDATA% is browsed by
// humans and by backup/cleanup tools, and ASCII survives both.
app.setPath("userData", path.join(app.getPath("appData"), character.dataDir));

// The character card is seeded into userData on first run and read from there
// afterwards, so程序更新不会覆盖人设；换角色只改这份文件即可。
const userPersonaCard = path.join(app.getPath("userData"), "persona-card.md");
const bundledPersonaCard = path.join(__dirname, character.bundledCard);
try {
  if (!fsSync.existsSync(userPersonaCard)) {
    fsSync.mkdirSync(path.dirname(userPersonaCard), { recursive: true });
    fsSync.copyFileSync(bundledPersonaCard, userPersonaCard);
  }
  persona.loadCard(fsSync.readFileSync(userPersonaCard, "utf8"));
} catch (_) {
  try {
    persona.loadCard(fsSync.readFileSync(bundledPersonaCard, "utf8"));
  } catch (_) {
    // No card shipped or unreadable: persona.js keeps its defaults.
  }
}

// Windows derives a notification's sender name from the App User Model ID. Left
// unset it falls back to the executable, which in development is electron.exe —
// so the first-run hint announced itself as "Electron". This must match the
// appId electron-builder is configured with.
const APP_ID = character.appId;
app.setAppUserModelId(APP_ID);

// Taskbar and window titles read app.name, which otherwise comes from
// package.json's ASCII "name" field. Set explicitly so the name is right in
// development too, not only after packaging.
const APP_NAME = character.appName;
app.setName(APP_NAME);

let win = null;
let duo = null;
let duoRun = null;
let duoGuestTurnController = null;
let menuWin = null;
let settingsWin = null;
let tipWin = null;
let calendarWin = null;
let chatLogWin = null;
let chatAbort = null;
let chatMessages = [];
let memoryText = "";
let messagesSinceSummary = 0;
let screenBusy = false;
let bubbleWin = null;
let stylesWin = null;
let tray = null;
let quitting = false;

let petSize = PET_SIZE_PX;
let hidden = false;
// 前台全屏（看视频、全屏游戏）时把桌宠藏起来，退出全屏再显示。
let fullscreenActive = false;
let fullscreenHidden = false;
let fullscreenWatch = null;
let trayIconFromFile = false;
// Timestamp of the last menu show, used to ignore a blur that is an artefact of
// the window appearing rather than the user clicking away.
let menuShownAt = 0;

// How long after showing the menu a blur is treated as noise. Windows may deny
// the foreground change outright — the pet's own window never activates the
// process — and that surfaces as an immediate blur.
const BLUR_GRACE_MS = 350;

// Speech bubble state. bubbleSay is what is on screen or on its way there;
// bubbleLayout is the measured rectangle, kept so the bubble can be moved again
// when the pet is dragged without having to measure it a second time.
let bubbleTimer = null;
let bubbleSay = null;
let bubbleLayout = null;

// True from launch until the first-run greeting is over. While it is set the
// pet waves instead of showing a remembered pose, so it has to outlive the
// config write that marks the first run as done.
let greetingPending = false;

let catalog = { skins: [], reactions: [] };
let currentSkin = null;

/** Everything the user can change, persisted as JSON in userData. */
let config = {
  firstRunDone: false,
  bubbleStyle: BUBBLE_STYLE_DEFAULT,
  autoReaction: true,
  // 看屏幕 and 定位 are switches in the settings window.
  vision: true,
  // Web search and page reading for the conversation.
  web: true,
  location: true,
  // "system" asks Windows for a position; "ip" falls back to the public IP.
  locationSource: "system",
  // zh / en / ja；首次启动时选，之后在设置里改。
  language: "",
  // Percent of idle lines that come from the model; the rest are local.
  idleApiRatio: 50,
  // Stand up and move around once an hour.
  sedentaryReminder: true,
  // Move around the desktop on her own while idle.
  wander: true,
  // On a sitting reminder, walk to the cursor and nudge it (opt-in: it takes
  // the mouse away from whatever the user was doing).
  // Reminders and alarms set through the conversation.
  reminders: true,
  // The day the low-balance line was last said; keeps it to once a day.
  lowBalanceNoticeDay: "",
  // Optional override for the update manifest (forks can point elsewhere).
  updateManifest: "",
  // Optional proxy for update requests, e.g. http://127.0.0.1:7897.
  updateProxy: "",
  // Which OpenAI-compatible service answers, what it calls the model, and the
  // key for it. Keys are stored per provider so switching back keeps them.
  provider: "deepseek",
  providerModel: "",
  providerBaseUrl: "",
  providerKeys: {}
};

/** True when a saved point still lands on a connected display. */
function isOnScreen(x, y) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    // A small tolerance so a pet parked flush against an edge still counts.
    return x >= a.x - 20 && y >= a.y - 20 && x < a.x + a.width && y < a.y + a.height;
  });
}

/**
 * Where the pet starts: wherever the user left it last time, if that spot is
 * still on a connected display. Unplugging a monitor would otherwise strand the
 * pet off-screen with no way to drag it back.
 */
function initialPetBounds(size) {
  const pos = config.petPos;
  if (
    pos &&
    Number.isInteger(pos.x) &&
    Number.isInteger(pos.y) &&
    isOnScreen(pos.x + Math.round(size / 2), pos.y + Math.round(size / 2))
  ) {
    return clampToDisplays({ x: pos.x, y: pos.y, width: size, height: size });
  }
  return anchorBounds(size);
}

let saveBoundsTimer = null;

/** Persist the pet's geometry, coalescing the flood of events during a drag. */
function rememberPetBounds(saveSize = false) {
  if (!saveSize && (moving || approaching)) return;
  clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    if (!saveSize && (moving || approaching)) return;
    const b = win.getBounds();
    config.petPos = { x: b.x, y: b.y };
    // 只有缩放时才写回尺寸。拖动只改位置，避免某些 DPI 缩放下把浮点误差
    // 累积成"越拖越大"。
    if (saveSize) config.petSize = petSize;
    saveConfig();
  }, 400);
}

// ---------------------------------------------------------------------------
// Paths
//
// In development the assets sit beside the source; once packaged they sit next
// to the executable, because they are shipped via extraFiles rather than baked
// into the asar. That is what lets a user drop their own GIFs into the folders.
// ---------------------------------------------------------------------------
function assetDir(name) {
  return app.isPackaged
    ? path.join(path.dirname(process.execPath), name)
    : path.join(__dirname, "assets", name);
}

function bundledAsset(name) {
  // Small assets that ARE packed into the asar.
  return path.join(__dirname, "assets", name);
}

function configPath() {
  return path.join(app.getPath("userData"), "config.json");
}

// ---------------------------------------------------------------------------
// Config, including the DeepSeek API key
//
// The key is encrypted with Electron's safeStorage, which on Windows is DPAPI:
// the ciphertext is bound to the current Windows account, so copying the config
// file to another machine is useless. Users paste a real key that can spend
// real money, so plaintext on disk is not acceptable.
// ---------------------------------------------------------------------------
async function loadConfig() {
  try {
    const saved = JSON.parse(await fsp.readFile(configPath(), "utf8"));
    if (saved && typeof saved === "object") config = { ...config, ...saved };
    if (config.provider && !providers.PROVIDERS.some((p) => p.id === config.provider)) {
      config.provider = providers.DEFAULT_PROVIDER;
      config.providerModel = "";
      config.providerBaseUrl = "";
    }
    // Keys used to live at the top level and only for DeepSeek.
    if ((config.apiKeyEnc || config.apiKeyPlain) && !providerKeySlot("deepseek")) {
      config.providerKeys = {
        ...(config.providerKeys || {}),
        deepseek: { enc: config.apiKeyEnc, plain: config.apiKeyPlain }
      };
      delete config.apiKeyEnc;
      delete config.apiKeyPlain;
    }
    // Fields from features that no longer exist (一言, 鼠标穿透, the old vision
    // model, the picker window) are dropped so the file stays honest.
    for (const dead of [
      "hitokoto",
      "hitokotoMinutes",
      "hitokotoCategories",
      "tts",
      "voice",
      "voiceAlwaysOn",
      "wakeName",
      "clickThrough",
      "sedentaryGrab",
      "visionBaseUrl",
      "visionModel",
      "pickerBounds",
      "chatBounds",
      "lastReaction",
      "spend"
    ]) {
      delete config[dead];
    }
  } catch (_) {
    // First run, or an unreadable file: defaults are fine.
  }
}

const writeQueues = new Map();

function writeFileQueued(filePath, content) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev
    .then(async () => {
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      await fsp.writeFile(filePath, content, "utf8");
    })
    .catch(() => {});
  writeQueues.set(filePath, next);
  return next;
}

async function saveConfig() {
  await writeFileQueued(configPath(), JSON.stringify(config, null, 2));
}

// --- model services -------------------------------------------------------
function currentProvider() {
  return providers.byId(config.provider || providers.DEFAULT_PROVIDER);
}

/** Base URL in use: the table's, and only 「自定义」 supplies its own. */
function providerBaseUrl() {
  const provider = currentProvider();
  return provider.id === "custom" ? String(config.providerBaseUrl || "") : String(provider.baseUrl || "");
}

function providerModel() {
  return String(config.providerModel || currentProvider().model || "");
}

function providerProtocol() {
  return currentProvider().protocol || "chat";
}

function providerKeySlot(id) {
  const map = config.providerKeys && typeof config.providerKeys === "object" ? config.providerKeys : {};
  return map[id || currentProvider().id] || null;
}

function setApiKey(key, id) {
  const target = id || currentProvider().id;
  if (!config.providerKeys || typeof config.providerKeys !== "object") config.providerKeys = {};
  // 精简服务列表后，旧配置里被移除的服务回落到 DeepSeek。
  if (config.provider && !providers.PROVIDERS.some((p) => p.id === config.provider)) {
    config.provider = providers.DEFAULT_PROVIDER;
    config.providerModel = "";
    config.providerBaseUrl = "";
  }
  if (!key) {
    delete config.providerKeys[target];
    return;
  }
  if (safeStorage.isEncryptionAvailable()) {
    config.providerKeys[target] = { enc: safeStorage.encryptString(key).toString("base64") };
  } else {
    // Never silently pretend it is protected; the settings window says so.
    config.providerKeys[target] = { plain: key };
  }
}

function getApiKey(id) {
  const slot = providerKeySlot(id);
  if (!slot) return null;
  try {
    if (slot.enc && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(slot.enc, "base64"));
    }
  } catch (_) {
    // A key saved under a different Windows account cannot be decrypted.
  }
  return slot.plain || null;
}

function hasApiKey(id) {
  return Boolean(providerKeySlot(id));
}

// ---------------------------------------------------------------------------
// Conversation history
//
// Kept in its own file rather than in config.json: it grows with every message
// and is rewritten far more often than a preference is, and a corrupted one
// should cost the chat, not the settings.
// ---------------------------------------------------------------------------
function chatHistoryPath() {
  return path.join(app.getPath("userData"), "chat.json");
}

async function loadChatHistory() {
  try {
    const saved = JSON.parse(await fsp.readFile(chatHistoryPath(), "utf8"));
    const list = saved && Array.isArray(saved.messages) ? saved.messages : [];
    chatMessages = list
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role, content: m.content, ts: Number(m.ts) || 0 }))
      .slice(-CHAT_KEEP_MESSAGES);
  } catch (_) {
    // First conversation, or an unreadable file: start empty.
  }
}

async function saveChatHistory() {
  await writeFileQueued(chatHistoryPath(), JSON.stringify({ messages: chatMessages }, null, 2));
}

/** Messages sent to the model: the persona first, then the recent thread. */
function chatPrompt() {
  const recent = chatMessages
    .slice(-CHAT_PROMPT_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content }));
  return [{ role: "system", content: systemPrompt() }, ...recent];
}

function pushChatMessage(role, content) {
  chatMessages.push({ role, content, ts: Date.now() });
  messagesSinceSummary += 1;
  if (chatMessages.length > CHAT_KEEP_MESSAGES) chatMessages = chatMessages.slice(-CHAT_KEEP_MESSAGES);
}

// ---------------------------------------------------------------------------
// Speech and vision helpers
//
// Windows ships the speech engines and the OCR engine; native/ holds the
// PowerShell wrappers that reach them. Everything here must degrade quietly:
// a missing microphone or a failed screenshot should not take the pet down.
// ---------------------------------------------------------------------------
function nativeScript(name) {
  const base = app.isPackaged ? process.resourcesPath : __dirname;
  return path.join(base, "native", name);
}

function memoryPath() {
  return path.join(app.getPath("userData"), "memory.md");
}

async function loadMemory() {
  try {
    memoryText = (await fsp.readFile(memoryPath(), "utf8")).trim().slice(0, memory.MAX_CHARS);
  } catch (_) {
    memoryText = "";
  }
}

async function saveMemory(text) {
  memoryText = memory.clamp(text);
  await writeFileQueued(memoryPath(), memoryText);
  return memoryText;
}

/** Mood labels the model may use, in the order they are listed to it. */
function moodLabels() {
  return Object.values(reactions.MOODS).map((m) => m.label).join(" / ");
}

/** The persona, what she remembers, and how to tag the mood of an answer. */
function personaConfig() {
  const lang = config.language || "zh";
  const resolved = persona.resolve(config.persona);
  if (lang !== "zh") {
    const translated = i18n.copyFor(lang);
    if (translated) resolved.copy = { ...translated };
  }
  resolved.lang = lang;
  return resolved;
}

function systemPrompt() {
  const cfg = personaConfig();
  const parts = [cfg.system];
  if (cfg.lang === "en") parts.push(character.enVoice);
  if (cfg.lang === "ja") parts.push(character.jaVoice);
  parts.push(naturalVoice.forLanguage(cfg.lang));
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  parts.push(
    "现在是 " +
      now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) +
      " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds()) +
      "（星期" + "日一二三四五六"[now.getDay()] + "）。"
  );
  parts.push("设置提醒时用本地时间，精确到秒（例如 2026-12-11T21:03:05），不要带 Z 或时区后缀。");
  if (memoryText) {
    parts.push(`你记得关于这个人的事：\n${memoryText}`);
  }
  if (config.autoReaction !== false) {
    parts.push(
      `说完话，另起一行写 <mood>标签</mood>，从这些里挑一个最贴切的：${moodLabels()}。这一行给程序看，用户不会看到，也不要解释。\n「嘲笑」只在用户自嘲、说了傻话或故意耍宝时跟着笑一下用；普通开心不要选它。`
    );
  }
  return parts.join("\n\n");
}

/** Pull the mood tag out of an answer. */
function splitMood(reply) {
  let label = "";
  const text = String(reply || "")
    .replace(MOOD_TAG, (_match, found) => {
      if (!label) label = found;
      return "";
    })
    .trim();
  return { text, label };
}

// ---------------------------------------------------------------------------
// Expression engine
//
// There is no "chosen" face any more. Whatever is on screen comes from a
// situation — the mood the model wrote, the cursor coming close, the app opening
// or closing, a line of idle chatter — and each situation picks at random from
// the handful of reactions that suit it.
// ---------------------------------------------------------------------------
// Situations pick by short name, not by mood: a mood group is too broad to be
// "suitable" (开心 also holds notification reactions, 难过 holds the bin), so
// each event has a hand-picked list of reactions that actually fit.
// 待机池不能放 mood=sleepy 的图：watchCursor/wander 会把 sleepy 当睡着；
// 待机没有 revertMs，会一直锁住鼠标靠近和走动（2026-12-21 Cozy-CupIdle 的 bug）。
const SET_IDLE = ["PNGTuber-Idle", "PNGTuber-Idle2", "Think-Serious", "Cozy-CupIdle", "Cozy-MugIdle"];
const SET_NEAR = ["Lurk-1", "Lurk-2", "Greeting-1", "Greeting-2", "Bell", "Exclamation", "Boop", "Salute-Energetic"];
const SET_FAR = ["Work-Normal", "Type-Normal", "PaidBreak-EasyMode", "StopsWorking", "Clean", "Broom"];
const SET_TOUCH = ["Shy-1", "Shy-2", "Shy-3", "Blushing-1", "Blushing-2", "Pat", "Pat-2", "CheekSqueeze", "Wink", "Boop", "dor"];
const SET_CLOSE = ["Sleep-Normal", "Sleep-Preparing-Stage1", "Sleep-Preparing-Stage2", "Work-Tired", "Work-Nap", "Cozy-CupIdle", "Cozy-MugIdle"];
const SET_DRAG = [
  "Scared-1", "Scared-2", "Nervous-1", "Nervous-2", "Slipper-1", "Slipper-2",
  "Surprise", "Popcat-Frame", "Dum-1", "Sweat", "Head-Shake"
];
const SET_DROP = ["Shy-1", "Shy-2", "Blushing-1", "Blink-1", "Laugh"];
// While strolling she holds a steering wheel; it is the only locomotion the
// pack has, and it reads as "on the move" better than an idle face.
const SET_WALK = ["Drive"];

let expressionEpoch = 0;
let expressionTimer = null;
// The mood currently on screen, so "asleep" can be handled specially.
let expressionMood = "";
let recentReactions = [];
// 对话里的表情要一直挂到气泡/输入框都消失，再回到待机。
let conversationHold = false;
let conversationMood = null;

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** A random reaction from an explicit list of short names, or null. */
function reactionForShortList(names, avoid = new Set()) {
  if (!Array.isArray(names) || names.length === 0) return null;
  const wanted = new Set(names);
  const hits = catalog.reactions.filter((file) => wanted.has(reactions.shortName(file)));
  if (!hits.length) return null;
  // 最近播过的不再马上重复：探头（Lurk）这种连续触发时尤其明显。
  const pool = hits.filter((file) => !avoid.has(reactions.shortName(file)));
  return pickOne(pool.length ? pool : hits);
}

/**
 * A random reaction for a mood key, or null.
 *
 * The curated subset comes first — a mood group on its own is too wide for a
 * face that is supposed to fit the moment — and the full group is only the
 * fallback for a pack that does not carry the curated names.
 */
function reactionForMoodKey(key, avoid = new Set()) {
  if (!key) return null;
  const curated = reactions.CURATED && reactions.CURATED[key];
  if (curated) {
    const hit = reactionForShortList(curated, avoid);
    if (hit) return hit;
  }
  const hits = catalog.reactions.filter((file) => {
    const known = reactions.describe(file);
    return known && known.mood === key && !avoid.has(reactions.shortName(file));
  });
  return hits.length ? pickOne(hits) : null;
}

function moodKeyForLabel(label) {
  return Object.keys(reactions.MOODS).find((key) => reactions.MOODS[key].label === label) || null;
}

/** Put a mood's expression on screen; revertMs returns to idle afterwards. */
function setExpression(key, { revertMs = 0 } = {}) {
  if (!win || win.isDestroyed()) return null;
  // 提醒保护期内，除了摇铃本身，任何其他表情都不许盖掉它。
  if (reminderLocked() && !(key === "Bell" || (Array.isArray(key) && key.includes("Bell")))) return null;
  const epoch = ++expressionEpoch;
  const avoid = new Set(recentReactions);
  const file =
    (Array.isArray(key) ? reactionForShortList(key, avoid) : reactionForMoodKey(key, avoid)) ||
    reactionForShortList(SET_IDLE, avoid);
  if (!file) return null;
  recentReactions.push(reactions.shortName(file));
  if (recentReactions.length > 6) recentReactions.shift();
  const known = reactions.describe(file);
  expressionMood = known ? known.mood : "";
  send("reaction", file);
  clearTimeout(expressionTimer);
  expressionTimer = null;
  if (revertMs > 0) {
    expressionTimer = setTimeout(() => {
      if (epoch === expressionEpoch) expressIdle();
    }, revertMs);
  }
  return file;
}

function expressIdle() {
  if (conversationHold) return;
  if (Date.now() < reminderHoldUntil) return;
  setExpression(SET_IDLE);
}

/** Leave with a face and a line, then quit. */
function quitApp() {
  if (quitting) return;
  quitting = true;
  clearTimeout(idleChatTimer);
  setExpression(SET_CLOSE);
  showBubble(personaConfig().copy.quitLine || "那我先睡啦～", 1200);
  setTimeout(() => app.quit(), 950);
}

// ---------------------------------------------------------------------------
// Idle life
//
// A line every few minutes to a couple of hours, plus expressions that follow
// the cursor: close = curious, gone = back to work.
// ---------------------------------------------------------------------------
const IDLE_CHAT_MIN_MS = 3 * 60 * 1000;
const IDLE_CHAT_MAX_MS = 120 * 60 * 1000;
// Both ranges are a multiple of the pet's size, so a big pet has a big
// personal space and a small one does not react from across the screen.
// Leave is deliberately tight: at the default 220px these are 176 / 220, so
// stepping back from the pet counts as "gone" instead of needing a big retreat.
const CURSOR_NEAR_FACTOR = 0.8;
const CURSOR_FAR_FACTOR = 0.85;

let idleChatTimer = null;
let cursorNear = false;

function scheduleIdleChat() {
  clearTimeout(idleChatTimer);
  const delay = IDLE_CHAT_MIN_MS + Math.random() * (IDLE_CHAT_MAX_MS - IDLE_CHAT_MIN_MS);
  idleChatTimer = setTimeout(() => {
    idleChatTimer = null;
    idleChatTick().catch(() => {});
  }, delay);
}

/**
 * One idle line: half the time from the model, otherwise from the local list.
 *
 * A model line costs a request, so it is only asked when a key exists and no
 * conversation is in flight; either way a local line stands in if it fails.
 */
async function idleChatTick() {
  try {
    if (reminderLocked()) return;
    const canTalk = !quitting && !hidden && !greetingPending && !chatAbort && !conversationHold && win && !win.isDestroyed();
    const ratio = Math.max(0, Math.min(100, Number(config.idleApiRatio) || 0));
    if (canTalk && hasApiKey() && Math.random() * 100 < ratio) {
      const generated = await generateIdleLine();
      if (generated) {
        if (!quitting && !hidden && !chatAbort) {
          setExpression(generated.mood, { revertMs: 30000 });
          bobWindow(2).catch(() => {});
          showBubble(generated.line, 9000);
        }
        return;
      }
    }
    if (canTalk) {
      const { mood, line } = personaConfig().idlePick();
      setExpression(mood, { revertMs: 30000 });
      bobWindow(2).catch(() => {});
      showBubble(line, 9000);
    }
  } finally {
    scheduleIdleChat();
  }
}

/** Ask the model for one line of small talk. Null on any failure. */
async function generateIdleLine() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const reply = await chat.converse({
      apiKey,
      messages: [
        {
          role: "system",
          content: [
            personaConfig().linePrompt("idle"),
            memoryText ? "你记得关于这个人的事：\n" + memoryText : "",
            "现在是 " + new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }) + "。",
            "最后另起一行写 <mood>标签</mood>，从这些里挑一个：" + moodLabels() + "。这一行不会给用户看。\n「嘲笑」只在用户自嘲、说了傻话或故意耍宝时跟着笑一下用；普通开心不要选它。"
          ]
            .filter(Boolean)
            .join("\n\n")
        },
        { role: "user", content: "（待机中，主动跟我说一句）" }
      ],
      model: providerModel(),
      protocol: providerProtocol(),
      baseUrl: providerBaseUrl(),
      maxTokens: 120,
      signal: controller.signal
    });
    const { text, label } = splitMood(reply);
    const line = String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!line) return null;
    return { line, mood: moodKeyForLabel(label) || SET_IDLE };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The user did something: the idle clock starts over. */
function noteActivity() {
  scheduleIdleChat();
}

function watchCursor() {
  if (!win || win.isDestroyed() || hidden || fullscreenActive || quitting) return;
  // Asleep: the cursor can come and go without waking her.
  if (expressionMood === "sleepy") return;
  // 对话表情期间不让鼠标靠近/离开改写。
  if (conversationHold) return;
  if (Date.now() < reminderHoldUntil) {
    cursorNear = false;
    return;
  }
  const bounds = win.getBounds();
  const cursor = screen.getCursorScreenPoint();
  const dx = Math.max(bounds.x - cursor.x, 0, cursor.x - (bounds.x + bounds.width));
  const dy = Math.max(bounds.y - cursor.y, 0, cursor.y - (bounds.y + bounds.height));
  const distance = Math.hypot(dx, dy);
  if (!cursorNear && distance < petSize * CURSOR_NEAR_FACTOR) {
    cursorNear = true;
    // Stays until the cursor leaves: she is paying attention, not posing.
    setExpression(SET_NEAR);
  } else if (cursorNear && distance > petSize * CURSOR_FAR_FACTOR) {
    cursorNear = false;
    // Ten seconds of "back to work", then the idle face again.
    setExpression(SET_FAR, { revertMs: 10000 });
  }
}

function chatting() {
  return Boolean(chatAbort) || replyTyping;
}

// ---------------------------------------------------------------------------
// Movement: wandering, bobbing, and the sitting reminder's cursor grab
// ---------------------------------------------------------------------------
const WANDER_MIN_MS = 50 * 1000;
const WANDER_MAX_MS = 120 * 1000;
// 只有连续一分钟没互动，才有机会起身溜达；每次到点再掷一次骰子。
const WANDER_IDLE_MS = 60 * 1000;
const WANDER_CHANCE = 0.20;
let lastInteractionAt = Date.now();

/** 任何一次点击、拖动、聊天、菜单都算互动，重新计时。 */
function noteInteraction() {
  lastInteractionAt = Date.now();
}
let wanderTimer = null;
let moving = false;
let carrying = false;
// 提醒触发后的一小段时间：别让探头/待机/溜达把提醒表情盖掉。
let reminderHoldUntil = 0;
function reminderLocked() {
  return Date.now() < reminderHoldUntil;
}
// Wandering keeps a heading so the pet strolls back and forth instead of
// teleporting around, and every step scales with its own size.
let wanderDir = Math.random() < 0.5 ? -1 : 1;
let wanderLegs = 0;
// Desktop icons live along the left edge; keep that band clear so the pet
// never parks on top of them.
const ICON_SAFE_LEFT = 260;
// Slow walk: roughly this many pixels per second.
const WANDER_SPEED = 55;

function movePetTo(target, duration = 500) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve();
    const start = win.getBounds();
    const began = Date.now();
    const step = () => {
      if (!win || win.isDestroyed() || carrying || hidden || quitting || fullscreenActive) return resolve();
      const k = Math.min(1, (Date.now() - began) / Math.max(1, duration));
      const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      if (carrying) return resolve();
      win.setBounds({
        x: Math.round(start.x + (target.x - start.x) * ease),
        y: Math.round(start.y + (target.y - start.y) * ease),
        width: petSize,
        height: petSize
      });
      repositionBubble();
      if (k < 1) setTimeout(step, 16);
      else resolve();
    };
    step();
  });
}

function auxWindows() {
  return [menuWin, settingsWin, stylesWin, tipWin, askWin, calendarWin, chatLogWin];
}

function auxWindowOpen() {
  return auxWindows().some((auxWin) => auxWin && !auxWin.isDestroyed() && auxWin.isVisible());
}

function scheduleWander() {
  clearTimeout(wanderTimer);
  if (Date.now() < reminderHoldUntil) {
    wanderTimer = setTimeout(scheduleWander, reminderHoldUntil - Date.now() + 500);
    return;
  }
  const delay = WANDER_MIN_MS + Math.random() * (WANDER_MAX_MS - WANDER_MIN_MS);
  wanderTimer = setTimeout(wanderStep, delay);
}

async function wanderStep() {
  let walked = false;
  try {
    if (!config.wander || quitting || hidden || fullscreenActive || conversationHold || chatting() || carrying || moving) return;
    if (Date.now() < reminderHoldUntil) return;
    // Asleep means asleep: no strolling until something wakes her.
    if (expressionMood === "sleepy") return;
    // 一分钟内有互动就不走；之后每次到点还有概率继续待着。
    if (Date.now() - lastInteractionAt < WANDER_IDLE_MS) return;
    if (Math.random() > WANDER_CHANCE) return;
    if (!win || win.isDestroyed() || greetingPending || auxWindowOpen()) return;
    const bounds = win.getBounds();
    const { workArea } = screen.getDisplayMatching(bounds);
    const size = bounds.width;
    const minX = workArea.x + ICON_SAFE_LEFT;
    const maxX = workArea.x + workArea.width - bounds.width;

    // Occasionally pick a fresh spot anywhere clear of the icons; the rest of
    // the time keep walking the way we were going, so it reads as strolling.
    const relocate = Math.random() < 0.18 || maxX <= minX;
    let targetX;
    if (relocate) {
      // Even a "new spot" stays local: a short hop, not a screen crossing.
      targetX = bounds.x + (Math.random() * 2 - 1) * size * 0.8;
      wanderDir = Math.random() < 0.5 ? -1 : 1;
      wanderLegs = 1 + Math.floor(Math.random() * 3);
    } else {
      if (wanderLegs <= 0) {
        wanderDir = Math.random() < 0.5 ? -1 : 1;
        wanderLegs = 2 + Math.floor(Math.random() * 3);
      }
      // Short steps: 0.12x..0.34x of her own width, so she shuffles around
      // one spot instead of marching across the desktop.
      const stride = size * (0.12 + Math.random() * 0.22);
      targetX = bounds.x + wanderDir * stride;
      if (targetX < minX || targetX > maxX) {
        // Bounce off the edge (or the icon band) and keep walking.
        wanderDir = -wanderDir;
        targetX = bounds.x + wanderDir * stride;
      }
      wanderLegs -= 1;
    }

    targetX = Math.round(Math.max(minX, Math.min(targetX, maxX)));
    // A small vertical drift now and then; desktop icons are only an issue
    // horizontally, so this stays subtle.
    const driftY = Math.random() < 0.35 ? (Math.random() * 2 - 1) * size * 0.12 : 0;
    const targetY = Math.round(
      Math.max(workArea.y, Math.min(bounds.y + driftY, workArea.y + workArea.height - bounds.height))
    );

    const distance = Math.hypot(targetX - bounds.x, targetY - bounds.y);
    const duration = Math.min(4500, Math.max(3000, (distance / WANDER_SPEED) * 1000));
    moving = true;
    walked = true;
    setExpression(SET_WALK);
    await movePetTo({ x: targetX, y: targetY }, duration);
  } finally {
    moving = false;
    if (walked && !carrying && !chatting() && !auxWindowOpen()) expressIdle();
    scheduleWander();
  }
}

/** A short bounce: two hops above the current spot. */
async function bobWindow(times = 2) {
  if (!win || win.isDestroyed() || moving || carrying || hidden || fullscreenActive || quitting) return;
  const base = win.getBounds();
  moving = true;
  try {
    for (let i = 0; i < times; i++) {
      if (!win || win.isDestroyed() || carrying || hidden || fullscreenActive || quitting) break;
      win.setBounds({ x: base.x, y: base.y - 8, width: petSize, height: petSize });
      repositionBubble();
      await SLEEP(150);
      if (!win || win.isDestroyed() || carrying || hidden || fullscreenActive || quitting) break;
      win.setBounds({ x: base.x, y: base.y, width: petSize, height: petSize });
      repositionBubble();
      await SLEEP(150);
    }
  } finally {
    moving = false;
  }
}

let approaching = false;
// 用户一按住桌宠就中止"跟着鼠标走"，否则跟随循环会不停把窗口拽回光标。
let approachAbort = false;

/** 跟着鼠标走一段时间，再回原位；只动自己，不碰用户的鼠标。 */
async function approachCursor(durationMs = 10000) {
  if (approaching || !win || win.isDestroyed()) return;
  approachAbort = false;
  approaching = true;
  try {
    // 正在溜达/弹跳时先等它走完，否则移动会被 moving 挡掉。
    for (let i = 0; i < 80 && moving; i++) await SLEEP(100);
    if (moving || carrying || hidden || fullscreenActive || quitting || !win || win.isDestroyed()) return;
    moving = true;
    const original = win.getBounds();
    try {
      // 先走到光标旁边，然后 10 秒内持续跟随光标移动。
      const first = screen.getCursorScreenPoint();
      await movePetTo(
        { x: first.x - Math.round(petSize / 2), y: first.y - Math.round(petSize / 2) },
        600
      );
      const began = Date.now();
      while (
        Date.now() - began < durationMs &&
        win &&
        !win.isDestroyed() &&
        !carrying &&
        !approachAbort &&
        !hidden &&
        !fullscreenActive &&
        !quitting
      ) {
        const cursor = screen.getCursorScreenPoint();
        const next = clampToDisplays({
          x: cursor.x - Math.round(petSize / 2),
          y: cursor.y - Math.round(petSize / 2),
          width: petSize,
          height: petSize
        });
        win.setBounds(next);
        repositionBubble();
        await SLEEP(80);
      }
    } finally {
      if (!carrying && !approachAbort && !hidden && !fullscreenActive && !quitting) {
        await movePetTo({ x: original.x, y: original.y }, 600).catch(() => {});
      }
    }
  } finally {
    moving = false;
    approaching = false;
  }
}

/** What the pet shows at launch, before anything has happened. */
function initialExpressionFile() {
  const arrival = reactionForShortList(STARTUP_REACTIONS);
  if (arrival) return arrival;
  const file = reactionForShortList(SET_IDLE);
  if (file) return file;
  return catalog.reactions.includes(DEFAULT_REACTION) ? DEFAULT_REACTION : catalog.reactions[0] || null;
}

/**
 * Fold the recent conversation into memory.md once enough has been said.
 *
 * Runs after the answer is already on screen: the user asked for a reply, not
 * for a second round trip, and a failed summary is silent.
 */
async function maybeSummarise() {
  if (messagesSinceSummary < MEMORY_SUMMARY_EVERY) return;
  const apiKey = hasApiKey() ? getApiKey() : null;
  if (!apiKey) return;
  const recent = chatMessages.slice(-16);
  messagesSinceSummary = 0;
  try {
    const { text } = await chat.complete({
      apiKey,
      messages: memory.summariseMessages(memoryText, recent, personaConfig().name),
      maxTokens: 320,
      model: providerModel(),
      protocol: providerProtocol(),
      baseUrl: providerBaseUrl()
    });
    const next = memory.clamp(text);
    if (next) await saveMemory(next);
  } catch (_) {
    // Try again after a few more exchanges rather than on the very next one.
    messagesSinceSummary = Math.max(0, MEMORY_SUMMARY_EVERY - 3);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Assets — local only. There is no host to fall back to.
// ---------------------------------------------------------------------------
async function readLocal(rootName, relPath) {
  const base = assetDir(rootName);
  if (typeof relPath !== "string" || relPath === "") return null;
  const full = path.resolve(base, relPath);
  // Refuse anything that escapes the asset root, however the name was crafted.
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  try {
    const bytes = new Uint8Array(await fsp.readFile(full));
    return bytes.length ? bytes : null;
  } catch (_) {
    return null;
  }
}

async function resolveAsset(kind, a, b) {
  if (kind === "skin") {
    const file = ROLE_FILE[b];
    if (!file) return null;
    return readLocal("素材", a === DEFAULT_SKIN ? file : `${a}/${file}`);
  }
  if (kind === "reaction") return readLocal(REACTION_DIR, a);
  return null;
}

/** Skin names: the 素材 root plus every subdirectory holding the five GIFs. */
async function listSkins() {
  const names = [];
  try {
    const root = assetDir("素材");
    for (const entry of await fsp.readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const inner = await fsp.readdir(path.join(root, entry.name)).catch(() => []);
      if (inner.includes("1.gif")) names.push(entry.name);
    }
    const top = await fsp.readdir(root).catch(() => []);
    if (top.includes("1.gif")) names.unshift(DEFAULT_SKIN);
  } catch (_) {
    // Nothing usable; the renderer reports it.
  }
  return names;
}

async function listReactions() {
  try {
    const entries = await fsp.readdir(assetDir(REACTION_DIR));
    // GIF by default; APNG and friends are allowed so a pack can mix formats.
    return entries.filter((f) => /\.(gif|apng|png|webp)$/i.test(f)).sort();
  } catch (_) {
    return [];
  }
}

async function refreshCatalog() {
  catalog.skins = await listSkins();
  if (catalog.reactions.length === 0) catalog.reactions = await listReactions();
  if (!currentSkin || !catalog.skins.includes(currentSkin)) {
    currentSkin = catalog.skins[0] || null;
  }
  return catalog;
}

// ---------------------------------------------------------------------------
// Pet window
// ---------------------------------------------------------------------------
function anchorBounds(size) {
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + workArea.width - size - EDGE_MARGIN + (character.anchorOffsetX || 0));
  const y = Math.round(workArea.y + workArea.height - size - EDGE_MARGIN);
  // Clamp so a misreported work area can never push the pet off-screen.
  return {
    x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - size)),
    y: Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - size)),
    width: size,
    height: size
  };
}

function createPetWindow() {
  win = new BrowserWindow({
    ...initialPetBounds(petSize),
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    // A pet must not steal focus from whatever you are typing in. On Windows
    // this maps to WS_EX_NOACTIVATE; the window still receives mouse input.
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // 不聚焦/被遮挡时也别把动画降频，否则短循环的 webp 看起来像静止的。
      backgroundThrottling: false
    }
  });

  // "screen-saver" outranks ordinary always-on-top windows, so the pet stays
  // visible over maximised and most fullscreen apps.
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  // The always-on listener lives in this window, so it is told the setting once
  // the page can hear it.
  // Remember where the user parks it and how big they zoom it, so the next
  // launch resumes that instead of snapping back to the corner.
  win.on("moved", () => {
    rememberPetBounds();
    repositionBubble();
  });
  // 切换分辨率或缩放后，Windows 可能把窗口尺寸改掉；重新按 petSize 钉一次。
  let displayTimer = null;
  const reapplySizeForDisplay = () => {
    clearTimeout(displayTimer);
    displayTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      win.setBounds(
        clampToDisplays({ x: b.x, y: b.y, width: petSize, height: petSize })
      );
    }, 300);
  };
  screen.on("display-metrics-changed", reapplySizeForDisplay);
  screen.on("display-added", reapplySizeForDisplay);
  screen.on("display-removed", reapplySizeForDisplay);

  win.on("resized", () => {
    if (carrying) {
      // 跨 DPI 拖动时系统可能改窗口尺寸：立刻按 petSize 钉回去。
      const b = win.getBounds();
      if (Math.abs(b.width - petSize) > 1 || Math.abs(b.height - petSize) > 1) {
        win.setBounds({ x: b.x, y: b.y, width: petSize, height: petSize });
      }
      return;
    }
    // 只有真正改尺寸时才记住。
    rememberPetBounds(true);
    repositionBubble();
  });
  win.on("closed", () => {
    clearTimeout(displayTimer);
    screen.removeListener("display-metrics-changed", reapplySizeForDisplay);
    screen.removeListener("display-added", reapplySizeForDisplay);
    screen.removeListener("display-removed", reapplySizeForDisplay);
    win = null;
  });
}

/**
 * Clamp a proposed pet rectangle so part of it always stays on a display.
 *
 * Without this the pet can be dragged fully past an edge — which is exactly
 * what happened while testing this, and leaves a window the user cannot grab
 * back without editing config.json by hand.
 */
function clampToDisplays(bounds) {
  const nearest = screen.getDisplayNearestPoint({
    x: bounds.x + Math.round(bounds.width / 2),
    y: bounds.y + Math.round(bounds.height / 2)
  });
  const a = nearest.workArea;
  const keep = Math.min(80, bounds.width, bounds.height); // grabbable sliver
  return {
    ...bounds,
    x: Math.min(Math.max(bounds.x, a.x - bounds.width + keep), a.x + a.width - keep),
    y: Math.min(Math.max(bounds.y, a.y - bounds.height + keep), a.y + a.height - keep)
  };
}

// ---------------------------------------------------------------------------
// Right-click menu — a custom window, not a native menu
//
// The pet's own menu is drawn in a frameless transparent window so it can match
// the pet's look. A native menu is styled by Windows and cannot be themed. The
// cost is that edge flipping, outside-click dismissal and Escape handling are
// ours to implement (see openMenu).
// ---------------------------------------------------------------------------
function menuItems() {
  const c = personaConfig().copy;
  return [
    { id: "screen", label: c.menuScreen, enabled: config.vision !== false },
    { id: "balance", label: c.menuBalance },
    { id: "calendar", label: c.menuCalendar },
    { id: "history", label: c.menuHistory },
    { type: "separator" },
    { id: "settings", label: c.menuSettings },
    { type: "separator" },
    { id: "quit", label: c.menuQuit }
  ];
}

/**
 * Keep our own windows above the pet.
 *
 * The pet sits at "screen-saver" always-on-top level so it floats over other
 * apps, which means it also floats over the picker and hides the cells
 * underneath it — and a left-click on the pet plays a random action, so a click
 * aimed at a covered cell appears to change the action by itself.
 *
 * Two attempts at the alternative failed and are worth not repeating:
 *   - Lowering the pet's level drops it below EVERY window, so the user's
 *     browser ends up covering it.
 *   - Making the pet ignore mouse events while the picker is open works, but
 *     then the pet cannot be dragged or clicked at all, which is worse.
 *
 * So instead the utility windows join the same topmost band; the focused,
 * activatable picker then wins the z-order against the non-activatable pet.
 */
function bindAbovePet(auxWin) {
  const raise = () => {
    if (!auxWin || auxWin.isDestroyed()) return;
    auxWin.setAlwaysOnTop(true, "screen-saver");
    auxWin.moveTop();
  };
  auxWin.on("show", raise);
  auxWin.on("focus", raise);
}

/**
 * Re-apply the pet's always-on-top level, on a timer.
 *
 * Windows does not actually guarantee that a topmost window stays on top. A
 * window that gets maximised or brought to the foreground can push ours back
 * down into the ordinary z-order band, and from inside the app the demotion is
 * invisible: WS_EX_TOPMOST is left set, so isAlwaysOnTop() goes on answering
 * true and there is nothing to watch for. Electron has documented the same
 * thing since 2015 (electron/electron#2097) and the workaround everyone lands
 * on is to re-apply the level rather than set it once.
 *
 * The re-apply genuinely reaches the window: setAlwaysOnTop ends at
 * SetWindowPos(hwnd, HWND_TOPMOST, ...) with no early-out on the way down
 * (NativeWindowViews -> Widget -> DesktopWindowTreeHostWin ->
 * HWNDMessageHandler::SetAlwaysOnTop), so a repeat call is a real re-assert
 * and not a no-op.
 *
 * That call puts the pet at the top of the topmost band, which is also where
 * our own windows sit, so whatever is on screen gets raised again afterwards.
 * bindAbovePet does that on show/focus, which is too early to help here.
 */
function holdPetOnTop() {
  if (!win || win.isDestroyed() || hidden || fullscreenActive || quitting) return;
  // Raising windows on a timer closes an open native dropdown: while a panel is
  // open the user is interacting with it, and re-asserting the z-order every
  // three seconds is what made the service list shut under the cursor.
  if (auxWindowOpen()) return;
  win.setAlwaysOnTop(true, "screen-saver");
  for (const auxWin of auxWindows()) {
    if (auxWin && !auxWin.isDestroyed() && auxWin.isVisible()) auxWin.moveTop();
  }
  if (bubbleWin && !bubbleWin.isDestroyed() && bubbleWin.isVisible()) bubbleWin.moveTop();
}

function createMenuWindow() {
  menuWin = new BrowserWindow({
    width: 200,
    height: 300,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  menuWin.setAlwaysOnTop(true, "screen-saver");
  menuWin.loadFile(path.join(__dirname, "renderer", "menu.html"));

  // Losing focus is how an outside click dismisses the menu. That is also why
  // this window is focusable while the pet itself is not — but see menuShownAt:
  // a blur that lands in the same instant as the show is not a user action.
  menuWin.on("blur", () => {
    if (Date.now() - menuShownAt < BLUR_GRACE_MS) return;
    closeMenu();
  });
  menuWin.on("closed", () => {
    menuWin = null;
  });
}

function openMenu() {
  if (!menuWin || menuWin.isDestroyed()) createMenuWindow();
  // Show only after the renderer has laid out and reported its size, otherwise
  // the menu visibly jumps from the provisional size to the real one.
  menuWin.webContents.send("menu:items", menuItems());
}

function closeMenu() {
  if (menuWin && !menuWin.isDestroyed() && menuWin.isVisible()) menuWin.hide();
}

/** Size and place the menu at the cursor, flipping near a screen edge. */
function placeMenu(width, height) {
  const point = screen.getCursorScreenPoint();
  const { workArea } = screen.getDisplayNearestPoint(point);
  let x = point.x;
  let y = point.y;
  if (x + width > workArea.x + workArea.width) x = point.x - width;
  if (y + height > workArea.y + workArea.height) y = point.y - height;
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
  y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height));
  menuWin.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
  // Stamp before showing: the blur guard measures from here, so a blur that
  // arrives as the window appears is not mistaken for a click elsewhere.
  menuShownAt = Date.now();
  menuWin.show();
  menuWin.focus();
}

function runMenuCommand(id) {
  closeMenu();
  switch (id) {
    case "screen":
      if (config.vision === false) showBubble("看屏幕关掉了，在设置里打开「看屏幕」～");
      else observeScreen();
      break;
    case "balance":
      // No key yet? Take the user somewhere they can fix that.
      if (hasApiKey()) showBalance();
      else openSettings(true);
      break;
    case "calendar":
      openCalendar();
      break;
    case "history":
      openChatLog();
      break;
    case "auto-start":
      setAutoStart(!autoStartEnabled());
      break;
    case "settings":
      openSettings(false);
      break;
    case "quit":
      quitApp();
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Speech bubble
//
// A third transparent always-on-top window, after the pet and the menu, on the
// same terms as the menu: the renderer draws it and reports how big the drawing
// came out, and main decides where it goes. Two things differ, both because of
// what a bubble is.
//
// It is anchored to the pet rather than to the cursor, so it is placed from the
// pet's bounds and moved again whenever the pet moves. And it must never take
// focus — the one promise this pet makes is that it does not pull the caret out
// of whatever you are typing in, and a greeting that did exactly that on
// startup would break the promise at the worst possible moment. So the window
// is created non-activatable, which also means there is no blur to dismiss it:
// it leaves on its own timer, or when it is clicked.
// ---------------------------------------------------------------------------

/**
 * How much bigger than the 220px default the bubble should be drawn.
 *
 * The pet zooms from 80px to 640px, and a bubble frozen at 13px looks like a
 * thumbtack next to the 640px case. Scaling is clamped at both ends: text has a
 * size below which it is simply hard to read, and past a point a bigger bubble
 * just covers more of the screen for no gain.
 */
function bubbleScale() {
  return Math.max(0.85, Math.min(1.3, petSize / PET_SIZE_PX));
}

/** Whether the pet is on screen, and so whether it can do the talking itself. */
function petCanSpeak() {
  return Boolean(win) && !win.isDestroyed() && !hidden;
}

/** Is there room for a bubble of this size on the given side of the pet? */
function bubbleFits(placement, height) {
  if (!win || win.isDestroyed()) return false;
  const p = win.getBounds();
  const { workArea } = screen.getDisplayNearestPoint({
    x: p.x + Math.round(p.width / 2),
    y: p.y + Math.round(p.height / 2)
  });
  // How far the drawing reaches out from the tail tip. Everything past that is
  // the transparent margin bubble.css keeps around it for the glow.
  const reach = height - BUBBLE_PAD;
  return placement === "above"
    ? p.y - BUBBLE_GAP - reach >= workArea.y
    : p.y + p.height + BUBBLE_GAP + reach <= workArea.y + workArea.height;
}

/** Put the window so the tail tip lands BUBBLE_GAP away from the pet. */
function placeBubble(width, height, placement) {
  const p = win.getBounds();
  const cx = p.x + Math.round(p.width / 2);
  const cy = p.y + Math.round(p.height / 2);
  const { workArea } = screen.getDisplayNearestPoint({ x: cx, y: cy });

  // The tail tip sits BUBBLE_PAD in from whichever window edge faces the pet;
  // the rest of the padding is the slack the glow lives in.
  let x = cx - Math.round(width / 2);
  let y =
    placement === "above"
      ? p.y - BUBBLE_GAP - (height - BUBBLE_PAD)
      : p.y + p.height + BUBBLE_GAP - BUBBLE_PAD;

  x = Math.max(workArea.x + 4, Math.min(x, workArea.x + workArea.width - width - 4));
  y = Math.max(workArea.y + 4, Math.min(y, workArea.y + workArea.height - height - 4));
  bubbleWin.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
}

/** Keep the bubble beside the pet after the pet has been dragged or zoomed. */
function repositionBubble() {
  if (!bubbleLayout || !bubbleWin || bubbleWin.isDestroyed() || !bubbleWin.isVisible()) return;
  if (!win || win.isDestroyed()) return;
  placeBubble(bubbleLayout.width, bubbleLayout.height, bubbleLayout.placement);
}

function hideBubble() {
  clearTimeout(bubbleTimer);
  bubbleTimer = null;
  bubbleLayout = null;
  replyTyping = false;
  const after = bubbleSay ? bubbleSay.onHide : null;
  bubbleSay = null;
  if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.hide();
  // Runs last, so whatever it changes happens with the bubble already gone.
  if (after) after();
  maybeEndConversationHold();
}

/** 气泡和输入框都没了，才结束对话表情。 */
function maybeEndConversationHold() {
  if (!conversationHold) return;
  const bubbleVisible = bubbleWin && !bubbleWin.isDestroyed() && bubbleWin.isVisible();
  const askVisible = askWin && !askWin.isDestroyed() && askWin.isVisible();
  if (bubbleVisible || askVisible) return;
  conversationHold = false;
  conversationMood = null;
  if (!chatting() && !greetingPending) expressIdle();
}

function createBubbleWindow() {
  bubbleWin = new BrowserWindow({
    // Provisional; replaced by the measured size before it is ever shown.
    width: 280,
    height: 120,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    // Non-activatable, exactly like the pet. It still receives the click that
    // dismisses it — focusable: false only affects activation, not input, which
    // is how the pet can be dragged without ever being focused.
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  bubbleWin.setAlwaysOnTop(true, "screen-saver");
  bubbleWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  bubbleReady = false;
  bubbleWin.loadFile(path.join(__dirname, "renderer", "bubble.html"));
  bubbleWin.on("closed", () => {
    bubbleWin = null;
  });
}

/** Hand the current text to the renderer, which answers with a measured size. */
function pushBubbleText() {
  if (!bubbleSay || !bubbleWin || bubbleWin.isDestroyed()) return;
  bubbleWin.webContents.send("bubble:show", {
    text: bubbleSay.text,
    skin: bubbleSay.skin,
    scale: bubbleSay.scale,
    placement: bubbleSay.placement
  });
}

/**
 * Say something next to the pet. `onHide` runs once the bubble is gone,
 * whichever way it went.
 *
 * How big a bubble is depends on the text and the scale, so it cannot be placed
 * until it has been drawn once: this hands the text over and waits for the
 * renderer to report back. bubbleMeasured does the rest.
 */
/**
 * The chosen style, or the default if config holds an id this build does not
 * know — which is what an older config file, or one edited by hand, would give.
 */
function bubbleStyle() {
  return BUBBLE_STYLES.some((s) => s.id === config.bubbleStyle)
    ? config.bubbleStyle
    : BUBBLE_STYLE_DEFAULT;
}

function showBubble(text, ms, onHide) {
  if (fullscreenActive) return;
  if (!win || win.isDestroyed()) return;
  if (typeof text !== "string" || !text.trim()) return;

  // A bubble replaced before it finished still owes its onHide. The first-run
  // greeting is the case that matters: it uses onHide to settle the pet out of
  // the wave, and dropping it because the user asked for a balance mid-greeting
  // would leave the pet waving for good.
  if (bubbleSay && bubbleSay.onHide) bubbleSay.onHide();

  const p = win.getBounds();
  const { workArea } = screen.getDisplayNearestPoint({
    x: p.x + Math.round(p.width / 2),
    y: p.y + Math.round(p.height / 2)
  });
  // Start on the roomier side, so the bubble rarely has to be flipped after
  // measuring — a flip is a second round trip and a visible relayout.
  const roomAbove = p.y - workArea.y;
  const roomBelow = workArea.y + workArea.height - (p.y + p.height);

  bubbleSay = {
    text,
    skin: bubbleStyle(),
    scale: bubbleScale(),
    placement: roomBelow > roomAbove ? "below" : "above",
    ms: ms || BUBBLE_HIDE_MS,
    onHide: onHide || null
  };

  if (!bubbleWin || bubbleWin.isDestroyed()) {
    // The renderer asks for the text once it has loaded — see bubble:ready.
    createBubbleWindow();
    return;
  }
  pushBubbleText();
}

function bubbleMeasured(size) {
  if (!bubbleSay || !bubbleWin || bubbleWin.isDestroyed() || !size) return;
  const width = Math.max(80, Math.ceil(size.width));
  const height = Math.max(40, Math.ceil(size.height));

  // The side chosen from the raw room may still be too short for a tall bubble.
  // If the other side takes it, redraw with the tail flipped — but only ever
  // once, so a bubble that fits nowhere settles for being clamped instead of
  // bouncing between the two.
  if (!bubbleFits(bubbleSay.placement, height) && !bubbleSay.flipped) {
    const other = bubbleSay.placement === "above" ? "below" : "above";
    if (bubbleFits(other, height)) {
      bubbleSay = { ...bubbleSay, placement: other, flipped: true };
      pushBubbleText();
      return;
    }
  }

  const { placement, ms } = bubbleSay;
  bubbleLayout = { width, height, placement };
  placeBubble(width, height, placement);
  bubbleWin.showInactive();
  // The entrance starts only now, so it is never spent while the window is
  // still hidden.
  bubbleWin.webContents.send("bubble:pop");
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(hideBubble, ms);
}

/**
 * First launch: wave, say hello, then settle down.
 *
 * The waving and the bubble are one gesture, so they start and end together —
 * endGreeting is driven by the bubble's own timer or by a click on it, never by
 * a second timer that could drift out of step with the first.
 */
function startGreeting() {
  greetingPending = true;
  setTimeout(() => {
    if (!greetingPending) return;
    // The card's own first message when there is one; otherwise the template.
    const hello = personaConfig().firstMessage || personaConfig().line("greeting");
    showBubble(hello, GREETING_MS, endGreeting);
  }, GREETING_DELAY_MS);
}

function endGreeting() {
  if (!greetingPending) return;
  greetingPending = false;
  // Settle into the ordinary pose, and remember it: the greeting is a one-time
  // thing, so the next launch should start where this one left off. If the GIF
  // is missing the catalog's first entry stands in.
  expressIdle();
}

// ---------------------------------------------------------------------------

/**
 * 每到整点查一次余额，并说出来。
 *
 * The ten-minute poll only maintains the running total and never speaks. This
 * is the one that reports: on the hour, so the number turns up at a predictable
 * moment instead of at whatever offset from launch the app happened to start
 * at. A hidden pet has no bubble to say it with, so that case falls back to
 * updating the tally in silence — an hourly notification would be worse than
 * saying nothing.
 */
// ---------------------------------------------------------------------------
// Sitting reminder
//
// Compares wall-clock sitting time with the system idle timer: five minutes
// without input counts as "got up", anything else counts as still at the desk.
// ---------------------------------------------------------------------------
const SEDENTARY_MS = 60 * 60 * 1000;
const SEDENTARY_IDLE_RESET_S = 5 * 60;
let sittingSince = Date.now();

function checkSitting() {
  if (config.sedentaryReminder === false) return;
  if (powerMonitor.getSystemIdleTime() > SEDENTARY_IDLE_RESET_S) {
    sittingSince = Date.now();
    return;
  }
  if (Date.now() - sittingSince < SEDENTARY_MS) return;
  sittingSince = Date.now();
  // 和普通提醒一样：铃铛脸、保护期、走到鼠标旁边，只是不动鼠标。
  reminderHoldUntil = Date.now() + 15000;
  setExpression(["Bell"], { revertMs: 30000 });
  sayIntent("sedentary", {}, null, { face: false }).catch(() => {});
  approachCursor().catch(() => {});
}

// ---------------------------------------------------------------------------
// Reminders, alarms and the daily journal
//
// The chat tools put items into schedule.js; this loop fires what is due and
// speaks it the same way the sitting reminder speaks: a line, a face, and (if
// the user asked for it) the cursor grab.
// ---------------------------------------------------------------------------
const REMINDER_CHECK_MS = 20 * 1000;
let reminderTimer = null;

/** 给最近的一条提醒单独定一个精确到毫秒的闹钟，20 秒轮询只做兜底。 */
function scheduleNextReminder() {
  clearTimeout(reminderTimer);
  reminderTimer = null;
  let next = null;
  try {
    next = schedule.upcoming()[0] || null;
  } catch (_) {
    return;
  }
  if (!next) return;
  const delay = new Date(next.at).getTime() - Date.now();
  if (!Number.isFinite(delay)) return;
  // setTimeout 的上限约 24.8 天，超过就分段等。
  const wait = Math.max(30, Math.min(delay + 30, 2147483000));
  reminderTimer = setTimeout(async () => {
    await checkReminders();
    scheduleNextReminder();
  }, wait);
}

function fireReminder(item) {
  reminderHoldUntil = Date.now() + 15000;
  const bob = bobWindow(2).catch(() => {});
  // 到点就用摇铃那张脸。
  setExpression(["Bell"], { revertMs: 30000 });
  sayIntent("reminder", { text: item.text }, null, { face: false }).catch(() => {});
  // 提醒到点时走到鼠标旁边待一会儿；只移动，不碰鼠标。
  bob.then(() => approachCursor()).catch(() => {});
  if (calendarWin && !calendarWin.isDestroyed()) calendarWin.webContents.send("calendar:changed");
}

async function checkReminders() {
  if (quitting) return;
  let due = [];
  try {
    due = await schedule.due();
  } catch (_) {
    return;
  }
  for (const item of due) {
    await schedule.markFired(item.id).catch(() => {});
    fireReminder(item);
  }
  if (due.length) scheduleNextReminder();
}

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Ask the model what today was worth remembering.
 *
 * "Nothing special" is a valid answer and means no entry: a journal full of
 * "nothing happened" is worse than no journal.
 */
async function writeJournal() {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const now = new Date();
  const day = now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate());
  const recent = chatMessages
    .slice(-40)
    .map((m) => (m.role === "user" ? "用户：" : "我：") + String(m.content).slice(0, 200))
    .join("\n");
  try {
    const { text } = await chat.complete({
      apiKey,
      messages: [
        { role: "system", content: personaConfig().system },
        {
          role: "user",
          content:
            "下面是今天我们聊过的内容。\n\n" + (recent || "（今天几乎没说话）") +
            "\n\n用两三句话记下今天真正发生的事（做了决定、遇到什么事、心情怎么样）。" +
            "如果只是普通寒暄、没有值得记的，就只回一个字：无。"
        }
      ],
      maxTokens: 220,
      model: providerModel(),
      protocol: providerProtocol(),
      baseUrl: providerBaseUrl()
    });
    const clean = String(text || "").trim();
    if (!clean || clean === "无" || clean === "無" || clean.includes("没有特别")) return null;
    await schedule.addJournal(day, clean.slice(0, 400));
    if (calendarWin && !calendarWin.isDestroyed()) calendarWin.webContents.send("calendar:changed");
    return clean;
  } catch (_) {
    return null;
  }
}

function scheduleJournal() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(23, 30, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(async () => {
    await writeJournal().catch(() => {});
    scheduleJournal();
  }, next - now);
}


// ---------------------------------------------------------------------------
// Update check
// ---------------------------------------------------------------------------
// 更新清单放在自己的仓库里；人设文件不会进清单，换角色也不受影响。

/**
 * Ask a provider which models it serves.
 *
 * OpenAI-compatible services answer GET /models, Anthropic answers GET
 * /v1/models, Gemini answers GET /models?key=. Anything unexpected is an error
 * the caller turns into "keep the table's list".
 */
async function fetchModels(provider, baseUrl, key) {
  const root = String(baseUrl)
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "");
  let url = root + "/models";
  const headers = {};
  if (provider.protocol === "anthropic") {
    url = root + "/v1/models";
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (provider.protocol === "gemini") {
    url = root + "/models?key=" + encodeURIComponent(key);
  } else {
    headers.Authorization = "Bearer " + key;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    let ids = [];
    if (Array.isArray(data.data)) ids = data.data.map((m) => m.id || m.name);
    else if (Array.isArray(data.models)) ids = data.models.map((m) => String(m.name || m.id || "").replace(/^models\//, ""));
    return [...new Set(ids)]
      .map((id) => String(id || "").trim())
      .filter((id) => id && !/^\s*$/.test(id))
      .slice(0, 80);
  } finally {
    clearTimeout(timer);
  }
}

async function checkUpdate() {
  const current = app.getVersion();
  try {
    const result = await updater.check(config.updateManifest || "", config.updateProxy || "");
    return {
      ok: true,
      current,
      latest: result.latest,
      newer: result.newer,
      notes: result.notes,
      url: result.url,
      files: result.plan.length,
      bytes: result.totalBytes,
      plan: result.plan.map((item) => item.path)
    };
  } catch (err) {
    return { ok: false, current, error: (err && err.message) || "连不上更新服务器" };
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function openSettings(focusKeyField) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    if (focusKeyField) settingsWin.webContents.send("settings:focus-key");
    return;
  }
  const workArea = screen.getPrimaryDisplay().workArea;
  settingsWin = new BrowserWindow({
    width: 560,
    // Fixed, with the page scrolling inside: resizing the window while a
    // <select> is open makes Windows close the dropdown mid-selection.
    height: Math.min(780, workArea.height - 80),
    resizable: false,
    maximizable: false,
    title: APP_NAME + " · " + (personaConfig().copy.windowSettings || "设置"),
    icon: bundledAsset("icon.ico"),
    backgroundColor: "#0f1f2b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, "renderer", "settings.html"));
  bindAbovePet(settingsWin);
  settingsWin.on("closed", () => {
    settingsWin = null;
  });
}

// ---------------------------------------------------------------------------
// Quick ask
//
// Talking to the pet is one line under it, not a separate window: click the pet,
// type, press Enter. The answer is typed out in the speech bubble above it.
// ---------------------------------------------------------------------------
let askWin = null;
let askShownAt = 0;
let replyTyping = false;

function askBounds() {
  const p = win.getBounds();
  const width = 430;
  const height = 56;
  const { workArea } = screen.getDisplayNearestPoint({
    x: p.x + Math.round(p.width / 2),
    y: p.y + Math.round(p.height / 2)
  });
  let x = p.x + Math.round(p.width / 2) - Math.round(width / 2);
  let y = p.y + p.height + 10;
  // Below by default; above when the pet sits near the bottom edge.
  if (y + height > workArea.y + workArea.height) y = p.y - height - 10;
  x = Math.max(workArea.x + 4, Math.min(x, workArea.x + workArea.width - width - 4));
  y = Math.max(workArea.y + 4, Math.min(y, workArea.y + workArea.height - height - 4));
  return { x: Math.round(x), y: Math.round(y), width, height };
}

function createAskWindow() {
  askWin = new BrowserWindow({
    ...askBounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  askWin.setAlwaysOnTop(true, "screen-saver");
  askWin.loadFile(path.join(__dirname, "renderer", "ask.html"));
  askWin.webContents.on("did-finish-load", () => {
    if (!askWin || askWin.isDestroyed()) return;
    askWin.webContents.send("ask:focus");
    sendAskInfo();
    broadcastDuoState();
  });
  askWin.on("blur", () => {
    // A blur that lands while the window is still appearing is not a click elsewhere.
    if (Date.now() - askShownAt < 250) return;
    closeAsk();
  });
  askWin.on("closed", () => {
    askWin = null;
  });
}

function openAsk() {
  if (!win || win.isDestroyed()) return;
  if (!askWin || askWin.isDestroyed()) createAskWindow();
  askWin.setBounds(askBounds());
  askShownAt = Date.now();
  // The always-on listener would hear the same sentence and answer twice.
  askWin.show();
  askWin.focus();
  askWin.webContents.send("ask:focus");
  sendAskInfo();
  broadcastDuoState();
}

function closeAsk() {
  if (askWin && !askWin.isDestroyed() && askWin.isVisible()) askWin.hide();
  maybeEndConversationHold();
}

function toggleAsk() {
  if (askWin && !askWin.isDestroyed() && askWin.isVisible()) closeAsk();
  else openAsk();
}

// ---------------------------------------------------------------------------
// Replies in the bubble
//
// The window shows a placeholder, then receives the whole answer once the model
// is done. The renderer reveals it a character at a time, so the pet looks like
// it is typing instead of dropping a paragraph on the desktop.
// ---------------------------------------------------------------------------
let bubbleReady = false;
let pendingBubbleType = null;

function sendBubbleType(msg) {
  if (!bubbleWin || bubbleWin.isDestroyed()) return;
  if (!bubbleReady) {
    pendingBubbleType = msg;
    return;
  }
  bubbleWin.webContents.send("bubble:type", msg);
}

// Reminders the user sets by talking: the model turns "明天九点叫我" into an
// ISO timestamp, and the scheduler in main fires it.
const REMINDER_TOOLS = [
  {
    type: "function",
    function: {
      name: "set_reminder",
      description:
        "Set a reminder or alarm for the user. Use the current time from the system prompt to work out the ISO timestamp. Ask before creating one only when the time or content is ambiguous.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "What to remind the user about, in their words" },
          at: { type: "string", description: "ISO 8601 local timestamp, e.g. 2026-12-08T21:30:00" },
          kind: { type: "string", enum: ["schedule", "alarm"], description: "alarm for a clock alarm, schedule otherwise" }
        },
        required: ["text", "at"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_reminders",
      description: "List the user's upcoming reminders and alarms.",
      parameters: { type: "object", properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "cancel_reminder",
      description: "Cancel a reminder by its id (from list_reminders).",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "Reminder id" } },
        required: ["id"]
      }
    }
  }
];

const SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The tools this conversation may use, given the menu switches. */
function chatTools() {
  const tools = [];
  if (config.web !== false) tools.push(...web.TOOLS);
  if (config.location !== false) tools.push(location.TOOL);
  if (config.reminders !== false) tools.push(...REMINDER_TOOLS);
  return tools.length ? tools : null;
}

function beginReplyBubble() {
  replyTyping = true;
  showBubble("…", 60000);
}

function updateReplyBubble(text) {
  if (!replyTyping) return;
  sendBubbleType({ text, done: false });
}

function endReplyBubble(text) {
  if (!bubbleWin || bubbleWin.isDestroyed()) return;
  sendBubbleType({ text, done: true });
  replyTyping = false;
  if (bubbleSay) bubbleSay.ms = 9000;
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(hideBubble, 9000);
}

/**
 * Store the answer, type it into the bubble, pick a face.
 *
 * Shared by typed conversation and the screen look, which differ only in what
 * they send to the model.
 */
async function finishReply(reply) {
  if (!reply || !reply.trim()) throw new Error("她没说话，再问一次试试");
  const { text: clean, label } = splitMood(reply);
  const finalText = clean || reply;
  pushChatMessage("assistant", finalText);
  await saveChatHistory();

  // The bubble is a bubble: a paragraph longer than this stops being readable
  // next to a 220px pet. The transcript keeps the whole answer.
  const shown = finalText.length > 260 ? finalText.slice(0, 260) + "…" : finalText;
  endReplyBubble(shown);
  const mood = moodKeyForLabel(label);
  if (mood) {
    // 挂住，不设定时器：等气泡（和输入框）都消失再回待机。
    conversationHold = true;
    conversationMood = mood;
    setExpression(mood);
  } else {
    expressIdle();
  }
  maybeSummarise().catch(() => {});
}

function failReplyBubble(text) {
  replyTyping = false;
  const shown = String(text || "出了点问题").slice(0, 160);
  if (bubbleWin && !bubbleWin.isDestroyed()) {
    sendBubbleType({ text: shown, done: true });
    if (bubbleSay) bubbleSay.ms = 8000;
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(hideBubble, 8000);
  } else {
    showBubble(shown, 8000);
  }
}
/**
 * Look at the screen and say something about it.
 *
 * Capture and OCR happen locally; only the recognised text reaches the model.
 * The screenshot is deleted as soon as it has been read.
 */
const CHAT_TIMEOUT_MS = 60 * 1000;
const DUO_INTENT_TIMEOUT_MS = 20 * 1000;

async function observeScreen() {
  if (screenBusy) return;
  if (!hasApiKey()) {
    showBubble("先给我填个 API Key 吧，在设置里。", 9000);
    openSettings(true);
    return;
  }
  if (chatAbort) {
    showBubble("等我先把刚才那句说完～", 5000);
    return;
  }
  screenBusy = true;
  let shot = null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  chatAbort = controller;
  try {
    shot = await screens.grab();
    beginReplyBubble();

    const apiKey = getApiKey();
    const history = chatPrompt().slice(1); // the system message is added below
    const imageMessage = {
      role: "user",
      content: [
        {
          type: "text",
          text: "（用户刚截了一张屏幕给你看）看情况用一两句话说说他在干什么、屏幕上有什么值得注意的，不用面面俱到。不要复述所有文字，也不要猜不出来的东西。屏幕右下角/边缘如果出现你自己这只桌宠，那是你自己，不要把它当成用户在看的画面内容来描述。"
        },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64," + shot.jpeg.toString("base64") } }
      ]
    };

    let reply = "";
    let userRecord = SCREEN_MARK + "\n（直接看了截图）";
    try {
      reply = await chat.converse({
        apiKey,
        messages: [{ role: "system", content: systemPrompt() }, ...history, imageMessage],
        tools: chatTools(),
        model: providerModel(),
        protocol: providerProtocol(),
        baseUrl: providerBaseUrl(),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      // Do not retry with OCR on auth, quota, permission, or rate-limit errors.
      if (err && [401, 402, 403, 429].includes(err.status)) throw err;
      // Image input refused (or the screenshot too large): read the text instead.
      const pngFile = await shot.ensurePngFile();
      const text = await voice.readImage(nativeScript("ocr.ps1"), pngFile);
      const seen = text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 40)
        .join("\n")
        .slice(0, 1200);
      userRecord = SCREEN_MARK + "\n" + (seen || "屏幕上没什么字。");
      reply = await chat.converse({
        apiKey,
        messages: [...chatPrompt(), { role: "user", content: userRecord }],
        tools: chatTools(),
        model: providerModel(),
        protocol: providerProtocol(),
        baseUrl: providerBaseUrl(),
        signal: controller.signal
      });
    }

    pushChatMessage("user", userRecord);
    await finishReply(reply);
  } catch (err) {
    if (err && err.name === "AbortError") failReplyBubble("算了，不看了。");
    else failReplyBubble(err && err.message ? err.message : "看不了屏幕，稍后再试");
  } finally {
    clearTimeout(timeout);
    if (chatAbort === controller) chatAbort = null;
    if (shot) await shot.cleanup();
    screenBusy = false;
  }
}

// ---------------------------------------------------------------------------
// Calendar window
// ---------------------------------------------------------------------------
/**
 * 聊天记录窗口：只读地翻看保存下来的对话，也可以一键清空。
 *
 * 清空同时清掉发给模型的历史（chat.json 和内存里的 chatMessages），
 * 下一次对话从零开始；memory.md 的长期记忆不在这里动。
 */
function openChatLog() {
  if (chatLogWin && !chatLogWin.isDestroyed()) {
    chatLogWin.show();
    chatLogWin.moveTop();
    chatLogWin.focus();
    return;
  }
  chatLogWin = new BrowserWindow({
    width: 560,
    height: 660,
    minWidth: 420,
    minHeight: 380,
    maximizable: false,
    title: APP_NAME + " · " + (personaConfig().copy.windowHistory || "聊天记录"),
    icon: bundledAsset("icon.ico"),
    backgroundColor: "#0f1f2b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  chatLogWin.setMenuBarVisibility(false);
  chatLogWin.loadFile(path.join(__dirname, "renderer", "chat-log.html"));
  bindAbovePet(chatLogWin);
  chatLogWin.on("closed", () => {
    chatLogWin = null;
  });
}

function openCalendar() {
  if (calendarWin && !calendarWin.isDestroyed()) {
    calendarWin.show();
    calendarWin.focus();
    calendarWin.moveTop();
    return;
  }
  calendarWin = new BrowserWindow({
    width: 560,
    height: 660,
    minWidth: 420,
    minHeight: 420,
    title: APP_NAME + " · " + (personaConfig().copy.windowCalendar || "日程与日记"),
    icon: bundledAsset("icon.ico"),
    backgroundColor: "#0f1f2b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  calendarWin.setMenuBarVisibility(false);
  calendarWin.loadFile(path.join(__dirname, "renderer", "calendar.html"));
  bindAbovePet(calendarWin);
  calendarWin.on("closed", () => {
    calendarWin = null;
  });
}

async function sendChat(text, options) {
  const message = typeof text === "string" ? text.trim() : "";
  if (!message) return;
  if (chatAbort) return;
  if (!win || win.isDestroyed()) return;
  const opts = options || {};
  const fromPeer = Boolean(opts.fromPeer);
  const peerName = String(
    opts.peerName ||
      (duo && duo.status().peer ? duo.status().peer.name : "") ||
      "对方"
  );

  const apiKey = hasApiKey() ? getApiKey() : null;
  if (!apiKey) {
    if (!fromPeer) {
      showBubble("先给我填个 API Key 吧，点输入框旁边的小齿轮就行。", 9000);
      openSettings(true);
    }
    return;
  }

  // 用户说“你们俩聊/讨论一下…” → 自动开头 3–8 回合。
  if (!fromPeer && looksLikeDuoDiscussion(message)) {
    const intentController = new AbortController();
    const intentTimeout = setTimeout(() => intentController.abort(), DUO_INTENT_TIMEOUT_MS);
    chatAbort = intentController;
    let intent = null;
    try {
      intent = await detectDuoDiscussionIntent(message, apiKey, intentController.signal);
    } catch (_) {
      intent = null;
    } finally {
      clearTimeout(intentTimeout);
      if (chatAbort === intentController) chatAbort = null;
    }
    if (intent && intent.discuss) {
      const started = startDuoChat({ topic: intent.topic, rounds: intent.rounds });
      if (started.ok) {
        return;
      }
      showBubble("现在没法让两个人一起聊：" + (started.error || "稍后再试"), 9000);
      return;
    }
  }

  const prompt = chatPrompt();
  if (fromPeer) {
    const hostReply = String(opts.hostReply || "").trim().slice(0, 600);
    prompt[0] = {
      role: "system",
      content:
        String(prompt[0].content || "") +
        "\n\n【自动接话】你刚才在旁边听见了用户对「" +
        peerName +
        "」说话，而且「" +
        peerName +
        "」已经回答：" +
        (hostReply ? "「" + hostReply + "」" : "（没拿到完整回答）") +
        "。现在轮到你自然接一句：可以直接回应用户，也可以顺着「" +
        peerName +
        "」的话补充、打岔或反驳。别复述对方的话，别替对方或用户回答，别解释规则；像朋友聊天一样，长短句都行，不必每句都说满。"
    };
  }
  const messages = [...prompt, { role: "user", content: message }];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  chatAbort = controller;
  beginReplyBubble();

  try {
    const reply = await chat.converse({
      apiKey,
      messages,
      tools: chatTools(),
      model: providerModel(),
      protocol: providerProtocol(),
      baseUrl: providerBaseUrl(),
      signal: controller.signal,
      onTool: async (name, args, signal) => {
        if (name === "set_reminder") {
          // 设置提醒的时候也先摇一下铃，而不是用聊天的表情。
          setExpression(["Bell"], { revertMs: 12000 });
          updateReplyBubble("记一下……");
          try {
            const item = await schedule.add({ text: args.text, at: args.at, kind: args.kind });
            scheduleNextReminder();
            if (calendarWin && !calendarWin.isDestroyed()) calendarWin.webContents.send("calendar:changed");
            return "已记下：" + item.text + "，时间 " + new Date(item.at).toLocaleString("zh-CN") + "（id " + item.id + "）";
          } catch (err) {
            return "没记成：" + ((err && err.message) || "时间格式不对");
          }
        }
        if (name === "list_reminders") {
          const list = schedule.all().filter((item) => !item.fired);
          if (list.length === 0) return "现在没有待办的提醒。";
          return list
            .map((item) => item.id + " · " + new Date(item.at).toLocaleString("zh-CN") + " · " + item.text)
            .join("\n");
        }
        if (name === "cancel_reminder") {
          const removed = await schedule.remove(String(args.id || ""));
          scheduleNextReminder();
          if (calendarWin && !calendarWin.isDestroyed()) calendarWin.webContents.send("calendar:changed");
          return removed ? "已经删掉了。" : "没找到这个 id。";
        }
        if (name === "get_location") {
          updateReplyBubble("我看看你在哪……");
          return location.runTool(nativeScript("location.ps1"), { signal, source: config.locationSource });
        }
        updateReplyBubble(name === "web_search" ? "我查一下……" : "我打开看看……");
        return web.runTool(name, args, { signal });
      }
    });
    pushChatMessage("user", message);
    await finishReply(reply);

    // 同一个问题，另一个角色在线时自动接一句；接完才放开输入。
    if (!fromPeer) {
      const peer = duo && duo.status().connected ? duo.status().peer : null;
      if (peer) {
        const replyText = String(splitMood(reply).text || "").trim();
        await requestPeerFollowup(message, replyText, peer.name, controller.signal);
      }
    }
  } catch (err) {
    if (err && err.name === "AbortError") failReplyBubble("算了，不说了。");
    else failReplyBubble(err && err.message ? err.message : "出了点问题，再说一次？");
  } finally {
    clearTimeout(timeout);
    if (chatAbort === controller) chatAbort = null;
  }
}

/** Quick gate before asking the model whether the user wants the two pets to talk. */
function looksLikeDuoDiscussion(text) {
  const s = String(text || "");
  if (!s) return false;
  const pair = /你俩|你两|你两个|你们俩|你们两(?:个)?|你们两位|你们二位|两位(?:桌宠|小可爱|妖精|小家伙)|二位|两个人|两位|两个(?:人|角色|桌宠|家伙|小可爱|妖精)|这(?:两|俩)(?:个)?|那(?:两|俩)(?:个)?|她俩|她们俩|她们两个|他俩|他们俩|他们两个|双方|互相|彼此|相互|琪露诺.*莉莉白|莉莉白.*琪露诺/.test(s) || /\b(you two|you both|both of you|the two of you|each other)\b/i.test(s);
  const talk = /聊|聊天|讨论|商量|说一下|说一说|对话|谈谈|说说|讲讲|辩论|探讨|争一争|争论|合计|研究|交流|认识|打招呼|介绍|夸|吐槽|拌嘴|对谈/.test(s) || /\b(chat|talk|discuss|debate|converse)\b/i.test(s);
  return pair && talk;
}

/** Read {discuss, topic, rounds} out of the classifier's small JSON answer. */
function parseDuoIntent(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/^`{0,3}(?:json)?\s*/i, "").replace(/\s*`{0,3}$/, "").trim();
  const match = s.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const obj = JSON.parse(match[0]);
    if (!(obj.discuss === true || obj.discuss === "true")) return { discuss: false };
    let rounds = Math.round(Number(obj.rounds));
    if (!Number.isFinite(rounds)) rounds = 4;
    rounds = Math.max(3, Math.min(8, rounds));
    return { discuss: true, topic: String(obj.topic || "").trim().slice(0, 120), rounds };
  } catch (_) {
    return null;
  }
}

async function detectDuoDiscussionIntent(message, apiKey, signal) {
  const system = [
    "你是一个只做判断的小分类器，不要扮演角色，也不要回复用户。",
    "判断用户这句话是不是想让两个桌宠（琪露诺和莉莉白）彼此聊天、讨论、辩论或商量。",
    "只有当用户明确是在让两个桌宠彼此对话、互相聊时，discuss 才是 true；只是向两只一起提问（例如“你们帮我想一下晚上吃什么吧”）、问他们刚才聊了什么、只是问其中一个人、让其中一个转告另一个、比较他们、或只叫其中一个做事，discuss 都是 false。不要因为句子里出现“你们/他们/她们”就判 true。例：“你们俩聊聊晚上吃什么”→是让两只聊，可以 true；“你们刚才聊了什么”→ false。",
    "只输出一个 JSON 对象，不要 Markdown、不要解释。字段：discuss（true 或 false）、topic（字符串）、rounds（3 到 8 的整数）。",
    "topic 用一句短语概括要聊的话题，最多 30 字；没有明确话题就留空。",
    "rounds 是一来一回算一回合；用户指定了就照用（夹到 3 到 8），没指定就按话题选一个 3 到 8 的回合数。"
  ].join("\n");
  const result = await chat.complete({
    apiKey,
    messages: [
      { role: "system", content: system },
      { role: "user", content: "用户说：" + message }
    ],
    maxTokens: 120,
    model: providerModel(),
    protocol: providerProtocol(),
    baseUrl: providerBaseUrl(),
    signal
  });
  const parsed = parseDuoIntent(result && result.text);
  if (!parsed) return null;
  if (!parsed.discuss) return { discuss: false };
  return { discuss: true, topic: parsed.topic || message.slice(0, 120), rounds: parsed.rounds };
}

/** The addressed pet has answered. Ask the other one to pick up the thread. */
async function requestPeerFollowup(message, replyText, peerName, signal) {
  if (!duo || !duo.status().connected) return;
  let res;
  try {
    res = await duo.sendPeerChat(message, { hostReply: replyText }, { signal, timeoutMs: 120000 });
  } catch (err) {
    res = { ok: false, error: (err && err.message) || "没连上" };
  }
  if (res && res.ok) return;
  if (signal && signal.aborted) return;
  const reason = res && res.busy ? "对方正在回上一句" : (res && res.error) || "暂时没连上";
  notify(APP_NAME + " · 双宠同聊", "「" + peerName + "」没接上话：" + reason);
}

// ---------------------------------------------------------------------------
// Dual characters (two instances, loopback pairing)
// ---------------------------------------------------------------------------

function duoStateSnapshot() {
  const base = duo
    ? duo.status()
    : { self: { id: character.id, name: personaConfig().name }, peer: null, connected: false };
  return { self: base.self, peer: base.peer, connected: base.connected };
}

function sendAskInfo() {
  if (!askWin || askWin.isDestroyed()) return;
  const state = duoStateSnapshot();
  askWin.webContents.send("ask:info", {
    name: state.self.name,
    connected: state.connected,
    peer: state.peer
  });
}

function broadcastDuoState() {
  if (!askWin || askWin.isDestroyed()) return;
  const state = duoStateSnapshot();
  askWin.webContents.send("duo:state", {
    self: state.self,
    peer: state.peer,
    connected: state.connected
  });
}

function handleDuoChange() {
  broadcastDuoState();
}

async function handlePeerChat(payload) {
  const message = String((payload && payload.message) || "").trim();
  const fromName = String((payload && payload.fromName) || "对方");
  if (!message) return { ok: false, error: "空消息" };
  if (!hasApiKey()) return { ok: false, error: "还没配置 API Key" };
  if (chatAbort || (duoRun && duoRun.running)) {
    return { ok: false, busy: true, error: "我现在正忙" };
  }
  const state = duo && duo.status();
  if (state && state.conversation && state.conversation.hostId !== character.id) {
    return { ok: false, busy: true, error: "正在双宠互聊" };
  }
  try {
    await sendChat(message, {
      fromPeer: true,
      peerName: fromName,
      hostReply: String((payload && payload.hostReply) || "")
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "没接上话" };
  }
}

async function generateDuoTurn({ topic, transcript, peerName, signal }) {
  const apiKey = hasApiKey() ? getApiKey() : "";
  if (!apiKey) throw new Error("还没配置 API Key");
  const selfName = personaConfig().name;
  const other = String(
    peerName || (duo && duo.status().peer ? duo.status().peer.name : "") || "对方"
  );
  const history = (Array.isArray(transcript) ? transcript : []).slice(-14);
  const lines = history.length
    ? history.map((item) => (item.speaker || "对方") + "：" + String(item.text || "")).join("\n")
    : "（你们还没有开口）";
  const rules = [
    "【双宠互聊】你现在是在和「" + other + "」聊天，不是在回答用户。",
    "保持你自己的身份和口吻，只说你自己的话；不要替「" + other + "」说话，不要猜对方说了什么，不要复述规则，也不要提自己是 AI 或语言模型。",
    "你们都是住在用户桌面上的角色，彼此认识；用户可能在一旁看着。",
    "长短句混着来：有时一句话带过，有时多说一两句；不必每次都写满，最多一百字。不要写旁白、动作、括号、列表或 Markdown。",
    topic ? "用户给的话题：" + topic : "没有指定话题，随便聊聊。"
  ].join("\n");
  const system = systemPrompt() + "\n\n" + rules;
  const userContent = "以下是刚才的对话：\n" + lines + "\n\n现在轮到你（" + selfName + "）说下一句。";
  const result = await chat.complete({
    apiKey,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userContent }
    ],
    maxTokens: 260,
    model: providerModel(),
    protocol: providerProtocol(),
    baseUrl: providerBaseUrl(),
    signal
  });
  const raw = String((result && result.text) || "").trim();
  const parsed = splitMood(raw);
  let text = String(parsed.text || "").replace(/\s+/g, " ").trim();
  if (!text) throw new Error("没有说出下一句");
  if (text.length > 160) text = text.slice(0, 160) + "…";
  return { text, mood: moodKeyForLabel(parsed.label) || "" };
}

async function generateAndShowDuoLine({ topic, transcript, peerName }, signal) {
  beginReplyBubble();
  try {
    const line = await generateDuoTurn({ topic, transcript, peerName, signal });
    const shown = line.text.length > 220 ? line.text.slice(0, 220) + "…" : line.text;
    endReplyBubble(shown);
    if (line.mood) setExpression(line.mood, { revertMs: 30000 });
    return line;
  } catch (err) {
    if ((err && err.name === "AbortError") || (signal && signal.aborted)) {
      if (replyTyping) failReplyBubble("好，先聊到这里。");
    } else if (replyTyping) {
      failReplyBubble("我没接上话……");
    }
    throw err;
  }
}

async function handlePeerTurn(payload, req, res) {
  if (!duo || !duo.status().connected) return { ok: false, error: "对方不在线" };
  if (!hasApiKey()) return { ok: false, error: "还没配置 API Key" };
  if (chatAbort || (duoRun && duoRun.running)) {
    return { ok: false, busy: true, error: "我现在正忙" };
  }
  const controller = new AbortController();
  chatAbort = controller;
  duoGuestTurnController = controller;
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on("close", onClose);
  try {
    const line = await generateAndShowDuoLine(
      {
        topic: payload && payload.topic,
        transcript: payload && payload.transcript,
        peerName: (payload && payload.peerName) || (duo.status().peer ? duo.status().peer.name : "对方")
      },
      controller.signal
    );
    return { ok: true, text: line.text, mood: line.mood };
  } catch (err) {
    if (err && err.name === "AbortError") return { ok: false, error: "已中断", aborted: true };
    return { ok: false, error: (err && err.message) || "没接上话" };
  } finally {
    res.removeListener("close", onClose);
    if (chatAbort === controller) chatAbort = null;
    if (duoGuestTurnController === controller) duoGuestTurnController = null;
  }
}

function handlePeerStop() {
  if (duoGuestTurnController) {
    try { duoGuestTurnController.abort(); } catch (_) {}
  }
}

function duoPause(run, text) {
  const ms = Math.max(1000, Math.min(4500, 700 + String(text || "").length * 45));
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      run.controller.signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    run.controller.signal.addEventListener("abort", done, { once: true });
  });
}

function startDuoChat(payload) {
  const topic = String((payload && payload.topic) || "").trim().slice(0, 120);
  let rounds = Number(payload && payload.rounds);
  if (!Number.isFinite(rounds)) rounds = 4;
  rounds = Math.max(3, Math.min(8, Math.round(rounds)));
  const status = duo ? duo.status() : null;
  if (!status || !status.connected) return { ok: false, error: "另一个角色还没上线" };
  if (chatAbort) return { ok: false, error: "现在正忙，等我说完这句" };
  if (duoRun && duoRun.running) return { ok: false, error: "已经在互聊了" };
  if (!hasApiKey()) return { ok: false, error: "先给我配一下 API Key" };
  if (!duo.beginConversation()) return { ok: false, error: "另一个角色正在互聊" };
  const controller = new AbortController();
  chatAbort = controller;
  const run = {
    running: true,
    stopping: false,
    controller,
    topic,
    rounds,
    transcript: [],
    selfId: character.id,
    selfName: personaConfig().name,
    peerId: status.peer.id,
    peerName: status.peer.name,
    error: "",
    startedAt: Date.now()
  };
  duoRun = run;
  broadcastDuoState();
  runDuoConversation(run).catch(() => {});
  return { ok: true };
}

async function runDuoConversation(run) {
  try {
    for (let i = 0; i < run.rounds; i += 1) {
      if (run.controller.signal.aborted) break;
      const mine = await generateAndShowDuoLine(
        { topic: run.topic, transcript: run.transcript, peerName: run.peerName },
        run.controller.signal
      );
      if (run.controller.signal.aborted) break;
      run.transcript.push({
        speakerId: run.selfId,
        speaker: run.selfName,
        text: mine.text,
        mood: mine.mood,
        ts: Date.now()
      });
      broadcastDuoState();
      await duoPause(run, mine.text);
      if (run.controller.signal.aborted) break;
      const guest = await duo.requestPeerTurn(
        { topic: run.topic, transcript: run.transcript, peerName: run.selfName },
        { signal: run.controller.signal, timeoutMs: 120000 }
      );
      if (run.controller.signal.aborted) break;
      if (!guest || !guest.ok) throw new Error((guest && guest.error) || "对方没接上话");
      const reply = String(guest.text || "").trim();
      if (!reply) throw new Error("对方没有说话");
      run.transcript.push({
        speakerId: run.peerId,
        speaker: run.peerName,
        text: reply,
        mood: guest.mood || "",
        ts: Date.now()
      });
      broadcastDuoState();
      await duoPause(run, reply);
    }
  } catch (err) {
    if (run.controller.signal.aborted) {
      if (!run.error) run.error = "先聊到这里。";
    } else {
      run.error = (err && err.message) || "聊不下去了。";
    }
  } finally {
    run.running = false;
    run.stopping = false;
    if (chatAbort === run.controller) chatAbort = null;
    if (duo) duo.endConversation();
    broadcastDuoState();
  }
}

function stopDuoChat() {
  if (!duoRun || !duoRun.running) return { ok: true };
  duoRun.stopping = true;
  if (!duoRun.error) duoRun.error = "先聊到这里。";
  try { duoRun.controller.abort(); } catch (_) {}
  if (duo) duo.sendPeerStop().catch(() => {});
  broadcastDuoState();
  return { ok: true };
}

function startDuoService() {
  if (duo) return;
  duo = new DuoService({
    id: character.id,
    name: personaConfig().name,
    presenceDir: path.join(app.getPath("appData"), "WhaleGirlPetDuo"),
    onPeerChat: handlePeerChat,
    onPeerTurn: handlePeerTurn,
    onPeerStop: handlePeerStop,
    onChange: handleDuoChange
  });
  duo.start().then(() => broadcastDuoState()).catch(() => {});
}

/**
 * The tip window.
 *
 * A plain framed window rather than another frameless one: it is something you
 * look at once and close, and a title bar is the clearest way to offer that.
 */
function openTip() {
  if (tipWin && !tipWin.isDestroyed()) {
    tipWin.show();
    tipWin.moveTop();
    tipWin.focus();
    return;
  }
  tipWin = new BrowserWindow({
    width: 380,
    height: 540,
    resizable: false,
    maximizable: false,
    title: APP_NAME + " · " + (personaConfig().copy.windowTip || personaConfig().copy.tipTitle || "请我喝杯奶茶"),
    icon: bundledAsset("icon.ico"),
    backgroundColor: "#0f1f2b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  tipWin.setMenuBarVisibility(false);
  tipWin.loadFile(path.join(__dirname, "renderer", "tip.html"));
  bindAbovePet(tipWin);
  tipWin.on("closed", () => {
    tipWin = null;
  });
}

/** ¥ rather than CNY — this is a desktop pet, not a bank statement. */
const CURRENCY_SIGN = { CNY: "¥", RMB: "¥", USD: "$", EUR: "€", JPY: "¥", GBP: "£" };

// Below this, the balance check says something on its own.
const LOW_BALANCE = 3;

/**
 * Say something when the balance is nearly gone, at most once a day.
 *
 * Runs on the silent polling path too: a key that runs dry is exactly the thing
 * the user would otherwise discover when a reply fails.
 */
function maybeWarnLowBalance(balance, currency) {
  if (!Number.isFinite(balance) || balance >= LOW_BALANCE) return;
  const today = new Date().toDateString();
  if (config.lowBalanceNoticeDay === today) return;
  config.lowBalanceNoticeDay = today;
  saveConfig();
  sayIntent("balance_low", { amount: money(balance, currency) }, ["sad", "speechless"]).catch(() => {});
}

/**
 * Say one persona line.
 *
 * The model phrases it when a key is available; the local template (same facts,
 * plain wording) stands in when it is not. Both go through persona.js, so
 * changing the persona changes what is said without touching this file.
 */
async function sayIntent(intent, data = {}, moods = null, opts = {}) {
  const fallback = personaConfig().line(intent, data);
  const generated = await generatePersonaLine(intent, data);
  const text = (generated && generated.line) || fallback;
  // The face matches the line: the model's mood tag when it wrote one,
  // otherwise the mood the caller considers suitable for this reminder.
  const mood = (generated && generated.mood) || (moods && pickOne(moods)) || null;
  if (quitting || !win || win.isDestroyed()) return;
  if (mood && !conversationHold && opts.face !== false) setExpression(mood, { revertMs: 30000 });
  if (petCanSpeak()) {
    showBubble(text, 12000);
  } else {
    const title = intent === "balance_low" ? "余额不足" : "提醒";
    notify(APP_NAME + " · " + title, text);
  }
}

/** One model-written line in persona, or null. Never throws. */
async function generatePersonaLine(intent, data) {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const { text } = await chat.complete({
      apiKey,
      messages: [
        {
          role: "system",
          content:
            personaConfig().linePrompt(intent, data) +
            "\n\n最后另起一行写 <mood>标签</mood>，从这些里挑一个：" + moodLabels() + "。这一行不会给用户看。\n「嘲笑」只在用户自嘲、说了傻话或故意耍宝时跟着笑一下用；普通开心不要选它。"
        },
        { role: "user", content: "（现在就说这一句）" }
      ],
      maxTokens: 80,
      model: providerModel(),
      protocol: providerProtocol(),
      baseUrl: providerBaseUrl(),
      signal: controller.signal
    });
    // The mood tag drives the expression; it never reaches the bubble.
    const { text: bare, label } = splitMood(String(text || ""));
    const line = bare.replace(/\s+/g, " ").trim();
    if (!line) return null;
    return { line: line.slice(0, 60), mood: moodKeyForLabel(label) };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function money(amount, currency) {
  const value = Number(amount);
  const fixed = Number.isFinite(value) ? value.toFixed(2) : "0.00";
  const code = String(currency || "").trim().toUpperCase();
  const sign = CURRENCY_SIGN[code];
  if (sign) return sign + fixed;
  // DeepSeek reports CNY; a missing currency is treated as the local one rather
  // than left as a bare number. An unknown code keeps its letters.
  if (!code) return "¥" + fixed;
  return fixed + " " + code;
}

/** Fill {placeholders} in a persona copy string. */
function fillCopy(text, data) {
  return String(text || "").replace(/\{(\w+)\}/g, (_all, key) =>
    data && data[key] != null ? String(data[key]) : ""
  );
}

// ---------------------------------------------------------------------------
// Bubble style chooser
//
// Five options is more than a menu wants, and their names say nothing on their
// own — nobody can choose between 「糖果泡」and 「深色玻璃」 from the words. So the
// choice is made by looking, in a window that draws one real bubble per style
// out of the same stylesheet the bubble itself uses.
// ---------------------------------------------------------------------------
function openStyles() {
  if (stylesWin && !stylesWin.isDestroyed()) {
    stylesWin.show();
    stylesWin.moveTop();
    stylesWin.focus();
    return;
  }
  stylesWin = new BrowserWindow({
    width: 800,
    height: 720,
    // Resizable, unlike the other utility windows: this one is a reflowing grid
    // and how much of it wants to be on screen at once depends on the display.
    minWidth: 520,
    minHeight: 420,
    maximizable: false,
    title: APP_NAME + " · " + (personaConfig().copy.windowStyles || "气泡样式"),
    icon: bundledAsset("icon.ico"),
    backgroundColor: "#16232d",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  stylesWin.setMenuBarVisibility(false);
  stylesWin.loadFile(path.join(__dirname, "renderer", "bubble-styles.html"));
  bindAbovePet(stylesWin);
  stylesWin.on("closed", () => {
    stylesWin = null;
  });
}

async function showBalance({ silent = false } = {}) {
  const c = personaConfig().copy;
  // The balance endpoint is DeepSeek's; other services do not have one.
  if (currentProvider().id !== "deepseek") {
    if (!silent) showBubble(c.balanceProvider, 7000);
    return;
  }
  const key = getApiKey();
  if (!key) {
    // Only bother the user about the missing key when they asked for a balance.
    if (!silent) {
      showBubble(c.balanceNoKey, 7000);
      openSettings(true);
    }
    return;
  }
  try {
    const res = await fetch(DEEPSEEK_BALANCE_URL, { headers: { authorization: "Bearer " + key } });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}${text ? "：" + text.slice(0, 200) : ""}`);
    // An account can hold more than one currency, and the first entry is not
    // guaranteed to be the one with money in it — that is what made the balance
    // read 0 while the account was funded. Prefer CNY, then whatever is largest.
    const data = JSON.parse(text);
    const infos = Array.isArray(data.balance_infos) ? data.balance_infos : [];
    const usable = infos
      .map((item) => ({ currency: item.currency, total: Number(item.total_balance) }))
      .filter((item) => Number.isFinite(item.total));
    if (usable.length === 0) throw new Error("余额接口没有返回数据");

    const cny = usable.find((item) => String(item.currency || "").toUpperCase() === "CNY" && item.total > 0);
    const info = cny || usable.reduce((best, item) => (item.total > best.total ? item : best), usable[0]);
    const balance = info.total;
    maybeWarnLowBalance(balance, info.currency);
    if (silent) return;
    const period = isPeakNow() ? c.balancePeriodPeak : c.balancePeriodIdle;
    const left = money(balance, info.currency);
    // The pet says it instead of Windows announcing it. A notification for
    // something the pet is already sitting there ready to be asked looked like
    // a different program interrupting — and the pet's own bubble can be drawn
    // in the app's colours. The notification survives only for a hidden pet,
    // which has no bubble to speak from.
    const line = fillCopy(c.balanceLine, { amount: left, period });
    if (petCanSpeak()) {
      showBubble(line);
    } else {
      notify(APP_NAME + " · 余额", line);
    }
  } catch (err) {
    if (silent) return;
    const message = err && err.message ? err.message : String(err);
    const line = fillCopy(c.balanceError, { error: message.slice(0, 70) });
    if (petCanSpeak()) {
      showBubble(line, 9000);
    } else {
      notify(APP_NAME + " · 余额查询失败", line);
    }
  }
}

function notify(title, body) {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: true }).show();
      return;
    }
  } catch (_) {
    // Fall through to the tray balloon so the value is never simply lost.
  }
  if (tray) tray.displayBalloon({ title, content: body });
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------
function trayIconImage() {
  try {
    const img = nativeImage.createFromPath(bundledAsset("tray.png"));
    if (!img.isEmpty()) {
      trayIconFromFile = true;
      // Tray slots are 16px at 100% scaling and 32px at 200%; 32 covers both.
      return img.resize({ width: 32, height: 32, quality: "best" });
    }
  } catch (_) {
    // Fall through to whatever the renderer sends.
  }
  trayIconFromFile = false;
  return nativeImage.createEmpty();
}

/**
 * The tray keeps a native menu. Windows owns the styling of that menu, so it
 * cannot match the pet's custom one; that inconsistency is accepted in exchange
 * for the tray remaining a dependable way back to the app when the pet is
 * hidden or click-through is on.
 */
function buildTrayMenu() {
  const c = personaConfig().copy;
  const items = [
    { label: hidden ? (c.trayShow || "显示桌宠") : (c.trayHide || "隐藏桌宠"), click: () => toggleHidden() },
    { type: "separator" },
    { label: c.menuScreen, enabled: config.vision !== false, click: () => runMenuCommand("screen") },
    { label: c.menuBalance, click: () => runMenuCommand("balance") },
    { label: c.menuCalendar, click: () => runMenuCommand("calendar") },
    { label: c.menuHistory, click: () => runMenuCommand("history") },
    { type: "separator" },
    { label: c.menuSettings, click: () => openSettings(false) },
    { type: "separator" },
    { label: c.menuQuit, click: () => quitApp() }
  ];
  return Menu.buildFromTemplate(items);
}

// ---------------------------------------------------------------------------
// Auto-start
//
// Windows stores this in HKCU\...\Run, so the OS is the source of truth and no
// copy is kept in config.json.
// ---------------------------------------------------------------------------
/**
 * Options for the login-item APIs.
 *
 * Windows matches the Run entry on executable AND arguments, so reading must
 * pass the same pair that writing did. Without this a development-mode entry
 * (electron.exe plus the project path) never matches, getLoginItemSettings
 * reports "off", and toggling the switch writes the entry again instead of
 * removing it — the switch appears to do nothing when turned off.
 */
function loginItemOptions(openAtLogin) {
  const options = { openAtLogin };
  if (!app.isPackaged) {
    // Development runs electron.exe, which on its own would boot a blank
    // Electron rather than this pet; it needs the project directory.
    options.path = process.execPath;
    options.args = [app.getAppPath()];
  }
  return options;
}

function autoStartEnabled() {
  try {
    return app.getLoginItemSettings(loginItemOptions(false)).openAtLogin;
  } catch (_) {
    return false;
  }
}

function setAutoStart(enabled) {
  try {
    app.setLoginItemSettings(loginItemOptions(enabled));
  } catch (_) {
    // Registry access can fail under policy; nothing useful to do about it.
  }
  refreshTray();
}

function refreshTray() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

/**
 * 全屏检测：native/fullscreen.ps1 每 0.7 秒看一眼前台窗口，只在变化时输出 0/1。
 * 隐藏用 win.hide()，不碰用户的"托盘隐藏"状态，退出全屏能原样恢复。
 */
function setFullscreenActive(on) {
  if (on === fullscreenActive) return;
  fullscreenActive = on;
  if (!win || win.isDestroyed()) return;
  if (on) {
    if (!hidden && win.isVisible()) {
      win.hide();
      fullscreenHidden = true;
    }
    hideBubble();
    closeAsk();
    closeMenu();
  } else if (fullscreenHidden) {
    fullscreenHidden = false;
    if (!hidden && !quitting) win.showInactive();
  }
}

function startFullscreenWatch() {
  try {
    const script = nativeScript("fullscreen.ps1");
    if (!fsSync.existsSync(script)) return;
    fullscreenWatch = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, String(process.pid)], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
    let buffer = "";
    fullscreenWatch.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line === "1" || line === "0") setFullscreenActive(line === "1");
      }
    });
    fullscreenWatch.on("exit", () => {
      fullscreenWatch = null;
      if (!quitting) setTimeout(startFullscreenWatch, 3000);
    });
  } catch (_) {
    // 检测脚本起不来就当作没有全屏：桌宠照常显示。
  }
}

function toggleHidden() {
  if (!win || win.isDestroyed()) return;
  noteInteraction();
  hidden = !hidden;
  if (hidden) {
    win.hide();
    // A bubble floating beside a pet that is no longer there makes no sense.
    hideBubble();
  } else {
    win.showInactive();
  }
  refreshTray();
}

function send(cmd, arg) {
  if (win && !win.isDestroyed()) win.webContents.send("pet:exec", { cmd, arg });
}

/** Talk to the pet window on a channel of its own, not the pet:exec command bus. */
function sendPet(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/**
 * Show one action and remember it.
 *
 * The pet has no idle pose: whatever is picked stays on screen until something
 * else is picked, including across a restart. Deciding the name here rather
 * than in the renderer means random picks get remembered too.
 */
/** Resize keeping the bottom-right corner pinned, so the pet grows up-left. */
function applySize(next) {
  if (!win || win.isDestroyed()) return;
  const size = Math.max(MIN_SIZE_PX, Math.min(MAX_SIZE_PX, Math.round(next)));
  if (size === petSize) return;
  const old = win.getBounds();
  petSize = size;
  win.setBounds(
    clampToDisplays({
      x: old.x + (old.width - size),
      y: old.y + (old.height - size),
      width: size,
      height: size
    })
  );
  rememberPetBounds(true);
  // The bubble keeps the size it was measured at rather than being re-measured
  // for the new scale: the two would only differ partway through a zoom, and a
  // bubble that is up for a few seconds is not worth a second layout round
  // trip. It still follows the pet, which is the part that would look broken.
  repositionBubble();
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle("pet:catalog", async () => {
    await refreshCatalog();
    // `current` is what the pet should show on launch: the last action picked,
    // falling back to the built-in default when nothing has been picked yet —
    // or to the wave, while the first-run greeting is still on screen.
    const current = initialExpressionFile();
    // Display names for the picker; a pack the table does not know simply has
    // no entry and keeps its filename.
    const labels = {};
    for (const file of catalog.reactions) {
      const known = reactions.describe(file);
      if (known) labels[file] = { name: known.name, scene: known.scene };
    }
    return { ...catalog, currentSkin, petSize, current, labels, needTrayIcon: !trayIconFromFile };
  });

  ipcMain.handle("pet:asset", (_e, kind, a, b) => resolveAsset(kind, a, b));

  ipcMain.handle("settings:state", () => {
    const provider = currentProvider();
    const slot = providerKeySlot();
    return {
      hasKey: hasApiKey(),
      encrypted: Boolean(slot && slot.enc),
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
      configPath: configPath(),
      language: config.language || "zh",
      version: app.getVersion(),
      provider: {
        id: provider.id,
        // What is actually saved, not what the table would default to.
        model: String(config.providerModel || ""),
        baseUrl: providerBaseUrl(),
        overrideBaseUrl: String(config.providerBaseUrl || ""),
        defaultBaseUrl: provider.baseUrl,
        protocol: provider.protocol || "chat",
        custom: provider.id === "custom"
      },
      providers: providers.PROVIDERS.map((item) => ({
        id: item.id,
        label: item.label,
        baseUrl: item.baseUrl,
        model: item.model,
        models: item.models || [],
        keyUrl: item.keyUrl || "",
        keyHint: item.keyHint || "",
        note: item.note || ""
      })),
      savedKeys: Object.fromEntries(providers.PROVIDERS.map((item) => [item.id, hasApiKey(item.id)])),
    options: {
      web: config.web !== false,
      vision: config.vision !== false,
      location: config.location !== false,
      locationSource: config.locationSource === "ip" ? "ip" : "system",
      autoStart: autoStartEnabled(),
      idleApiRatio: Math.max(0, Math.min(100, Number(config.idleApiRatio) || 0)),
      sedentaryReminder: config.sedentaryReminder !== false,
      wander: config.wander !== false,
      }
    };
  });

  // The model list the service actually offers, so the field follows the
  // provider instead of a list that goes stale in the table.
  ipcMain.handle("settings:models", async (_e, payload) => {
    const provider = providers.byId(payload && payload.providerId);
    const baseUrl = provider.id === "custom" ? String(payload?.baseUrl || "") : provider.baseUrl;
    const key = String(payload?.key || "").trim() || getApiKey(provider.id);
    if (!baseUrl || !key) return { models: provider.models || [], live: false };
    try {
      return { models: await fetchModels(provider, baseUrl, key), live: true };
    } catch (_) {
      return { models: provider.models || [], live: false };
    }
  });

  // One save for the service, its model and (optionally) a new key.
  ipcMain.handle("settings:save-provider", async (_e, payload) => {
    const provider = providers.byId(payload && payload.providerId);
    config.provider = provider.id;
    config.providerModel = typeof payload?.model === "string" ? payload.model.trim() : "";
    config.providerBaseUrl =
      provider.id === "custom" && typeof payload?.baseUrl === "string"
        ? payload.baseUrl.trim().replace(/\/+$/, "")
        : "";
    const key = typeof payload?.key === "string" ? payload.key.trim() : "";
    if (key) setApiKey(key, provider.id);
    await saveConfig();
    return { ok: true };
  });

  ipcMain.handle("settings:clear-provider-key", async (_e, providerId) => {
    const target = providerId ? providers.byId(providerId).id : currentProvider().id;
    setApiKey(null, target);
    await saveConfig();
    return { hasKey: false };
  });

  // Only the key pages in the provider table may be opened from here.
  ipcMain.on("settings:open-url", (_e, url) => {
    const target = String(url || "");
    if (!/^https:\/\//i.test(target)) return;
    const allowed = providers.PROVIDERS.some((item) => item.keyUrl && target.startsWith(item.keyUrl));
    if (!allowed) return;
    shell.openExternal(target).catch(() => {});
  });

  // The feature switches that used to live in the right-click menu.
  ipcMain.handle("settings:save-options", async (_e, payload) => {
    const options = payload || {};
    if (typeof options.web === "boolean") config.web = options.web;
    if (typeof options.vision === "boolean") config.vision = options.vision;
    if (typeof options.location === "boolean") config.location = options.location;
    if (options.locationSource === "ip" || options.locationSource === "system") {
      config.locationSource = options.locationSource;
    }
    if (typeof options.sedentaryReminder === "boolean") config.sedentaryReminder = options.sedentaryReminder;
    if (typeof options.wander === "boolean") config.wander = options.wander;
    if (["zh", "en", "ja"].includes(options.language)) {
      config.language = options.language;
    }
    if (Number.isFinite(Number(options.idleApiRatio))) {
      config.idleApiRatio = Math.max(0, Math.min(100, Math.round(Number(options.idleApiRatio))));
    }
    await saveConfig();
    if (typeof options.autoStart === "boolean" && options.autoStart !== autoStartEnabled()) {
      setAutoStart(options.autoStart);
    }
    refreshTray();
    const copy = personaConfig().copy;
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.setTitle(APP_NAME + " · " + (copy.windowSettings || "设置"));
    if (calendarWin && !calendarWin.isDestroyed()) calendarWin.setTitle(APP_NAME + " · " + (copy.windowCalendar || "日程与日记"));
    if (chatLogWin && !chatLogWin.isDestroyed()) chatLogWin.setTitle(APP_NAME + " · " + (copy.windowHistory || "聊天记录"));
    if (stylesWin && !stylesWin.isDestroyed()) stylesWin.setTitle(APP_NAME + " · " + (copy.windowStyles || "气泡样式"));
    if (tipWin && !tipWin.isDestroyed()) tipWin.setTitle(APP_NAME + " · " + (copy.windowTip || copy.tipTitle || "请我喝杯奶茶"));
    return {
      language: config.language || "zh",
      web: config.web !== false,
      vision: config.vision !== false,
      location: config.location !== false,
      locationSource: config.locationSource === "ip" ? "ip" : "system",
      autoStart: autoStartEnabled(),
      idleApiRatio: Math.max(0, Math.min(100, Number(config.idleApiRatio) || 0)),
      sedentaryReminder: config.sedentaryReminder !== false,
      wander: config.wander !== false,
    };
  });

  ipcMain.handle("settings:check-update", () => checkUpdate());

  // 增量更新：只下载哈希不同的文件，替换完直接重启，不需要外部脚本。
  ipcMain.handle("update:apply", async () => {
    try {
      const result = await updater.check(config.updateManifest || "", config.updateProxy || "");
      if (result.plan.length === 0) return { ok: true, upToDate: true };
      const applied = await updater.apply(result.plan, result.proxyUsed || config.updateProxy || "");
      if (applied.changed > 0) {
        app.relaunch();
        setTimeout(() => app.exit(0), 500);
      }
      return { ok: true, restarting: applied.changed > 0, files: applied.changed };
    } catch (err) {
      return { ok: false, error: (err && err.message) || "更新失败" };
    }
  });

  ipcMain.on("app:relaunch", () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.on("settings:open-tip", () => {
    noteInteraction();
    openTip();
  });

  // Only GitHub release pages: the renderer hands over a URL from an API reply,
  // and this is the one place that opens an address it did not choose itself.
  ipcMain.on("settings:open-release", (_e, url) => {
    const target = String(url || "");
    if (!/^https:\/\/github\.com\//i.test(target)) return;
    shell.openExternal(target).catch(() => {});
  });
  ipcMain.on("settings:open-styles", () => {
    noteInteraction();
    openStyles();
  });
  ipcMain.on("settings:open-calendar", () => {
    noteInteraction();
    openCalendar();
  });

  ipcMain.handle("ui:copy", () => personaConfig().copy);

  ipcMain.handle("calendar:list", () => ({
    schedules: schedule.all(),
    journal: schedule.journalAll()
  }));

  ipcMain.handle("chat:log", () => ({
    name: personaConfig().name,
    messages: chatMessages.map((m) => ({ role: m.role, content: m.content, ts: m.ts || 0 }))
  }));

  // 把最近对话压成一段短摘要，保留人设相关的事实，清掉冗长上下文。
  ipcMain.handle("chat:compress", async () => {
    const before = chatMessages.length;
    if (!before) return { ok: true, summary: "", before: 0, after: 0 };
    const apiKey = getApiKey();
    if (!apiKey) return { ok: false, error: "还没配 Key" };
    const recent = chatMessages
      .slice(-40)
      .map((msg) => (msg.role === "user" ? "用户：" : "桌宠：") + String(msg.content).slice(0, 300))
      .join("\n");
    const instruction =
      "把下面这段桌宠和用户的对话压缩成一段不超过 120 字的中文摘要。" +
      "只保留：用户称呼/身份、喜好与忌讳、明确的约定和未完成的事、最近的情绪状态。" +
      "不要复述寒暄，不要编造。直接输出摘要正文，不要加引号或标题。";
    const complete = (messages, maxTokens) =>
      chat.complete({
        apiKey,
        messages,
        maxTokens,
        model: providerModel(),
        protocol: providerProtocol(),
        baseUrl: providerBaseUrl()
      });
    try {
      let raw = "";
      try {
        raw = (await complete(
          [
            { role: "system", content: instruction },
            { role: "user", content: recent }
          ],
          240
        )).text || "";
      } catch (_) {
        raw = "";
      }
      if (!String(raw).trim()) {
        // 有些服务对 system+user 的短请求会返回空，换成纯 user 再试一次。
        raw = (await complete(
          [{ role: "user", content: instruction + "\n\n" + recent }],
          400
        )).text || "";
      }
      if (!String(raw).trim()) {
        // 还是空就退回本地压缩：只留最近几条的要点，保证功能可用。
        raw = chatMessages
          .slice(-6)
          .map((msg) =>
            (msg.role === "user" ? "用户说：" : "桌宠说：") +
            String(msg.content).replace(/\s+/g, " ").slice(0, 60)
          )
          .join("；");
      }
      const summary = String(raw).replace(/\s+/g, " ").trim().slice(0, 160);
      if (!summary) return { ok: false, error: "没有可压缩的内容" };
      chatMessages = [{ role: "assistant", content: "（我记得之前聊过：" + summary + "）", ts: Date.now() }];
      messagesSinceSummary = 0;
      await saveChatHistory();
      return { ok: true, summary, before, after: 1 };
    } catch (err) {
      return { ok: false, error: (err && err.message) || "压缩失败" };
    }
  });

  ipcMain.handle("chat:clear", async () => {
    chatMessages = [];
    messagesSinceSummary = 0;
    await saveChatHistory();
    return { ok: true };
  });

  ipcMain.on("chatlog:close", () => {
    if (chatLogWin && !chatLogWin.isDestroyed()) chatLogWin.close();
  });

  ipcMain.handle("calendar:remove", async (_e, id) => {
    const removed = await schedule.remove(String(id || ""));
    if (removed) scheduleNextReminder();
    return { ok: removed };
  });

  ipcMain.handle("calendar:journal-now", async () => ({ text: await writeJournal() }));
  ipcMain.on("settings:balance", () => showBalance());



  ipcMain.on("pet:pointer-down", () => {
    // 按住桌宠时立刻取消自动跟随，交给拖动处理。
    approachAbort = true;
  });

  ipcMain.on("pet:drag", (_e, delta) => {
    noteInteraction();
    if (!win || win.isDestroyed() || !delta) return;
    const b = win.getBounds();
    const next = clampToDisplays({
      x: Math.round(b.x + (delta.dx || 0)),
      y: Math.round(b.y + (delta.dy || 0)),
      width: b.width,
      height: b.height
    });
    // 尺寸始终钉在 petSize：跨不同 DPI/分辨率的显示器时，Windows 会按
    // 缩放比例改动窗口大小，只挪位置就会"越拖越大"。这里用固定宽高，
    // 不读当前 bounds，避免把已经变大的尺寸再滚雪球。
    win.setBounds({ x: next.x, y: next.y, width: petSize, height: petSize });
    // Windows does not emit "moved" for a programmatic setBounds, so the drag
    // handler is what has to remember the position — and move the bubble, which
    // is anchored to the pet and would otherwise be left behind mid-drag.
    rememberPetBounds();
    repositionBubble();
  });

  ipcMain.on("pet:resize", (_e, size) => {
    noteInteraction();
    applySize(size);
  });

  ipcMain.on("pet:context-menu", () => {
    noteInteraction();
    openMenu();
  });

  // Picked up: startled while held, a little embarrassed when put down.
  ipcMain.on("pet:drag-state", (_e, dragging) => {
    carrying = Boolean(dragging);
    if (dragging) {
      setExpression(SET_DRAG);
      return;
    }
    // 松手时再钉一次尺寸，跨 DPI 拖动也不会把变大后的尺寸留下。
    if (win && !win.isDestroyed()) {
      const b = win.getBounds();
      if (Math.abs(b.width - petSize) > 1 || Math.abs(b.height - petSize) > 1) {
        win.setBounds({ x: b.x, y: b.y, width: petSize, height: petSize });
      }
    }
    if (conversationHold && conversationMood) setExpression(conversationMood);
    else setExpression(SET_DROP, { revertMs: 5000 });
  });

  // A single click on the pet is the way into the conversation.
  ipcMain.on("pet:ask", () => {
    noteInteraction();
    // Touch: the cursor landed on her. Answer with a face before the box opens.
    if (!conversationHold) setExpression(SET_TOUCH, { revertMs: 12000 });
    noteActivity();
    toggleAsk();
  });

  ipcMain.on("pet:menu-ready", () => {
    if (menuWin && !menuWin.isDestroyed()) menuWin.webContents.send("menu:items", menuItems());
  });

  ipcMain.on("pet:menu-size", (_e, size) => {
    if (!menuWin || menuWin.isDestroyed() || !size) return;
    const width = Math.max(120, Math.ceil(size.width));
    const height = Math.max(40, Math.ceil(size.height));
    placeMenu(width, height);
  });

  ipcMain.on("pet:menu-command", (_e, id) => {
    noteInteraction();
    runMenuCommand(id);
  });

  ipcMain.on("pet:menu-close", () => closeMenu());

  ipcMain.on("pet:tray-icon", (_e, dataUrl) => {
    if (trayIconFromFile || !tray) return;
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png")) return;
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!img.isEmpty()) tray.setImage(img);
    } catch (_) {
      // Keep the current icon; a bad thumbnail is not worth failing over.
    }
  });

  ipcMain.on("bubble:ready", () => {
    bubbleReady = true;
    pushBubbleText();
    if (pendingBubbleType) {
      const pending = pendingBubbleType;
      pendingBubbleType = null;
      if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.webContents.send("bubble:type", pending);
    }
  });

  ipcMain.on("bubble:size", (_e, size) => bubbleMeasured(size));

  // 文字全部显示完再停 5 秒；"…" 这种思考占位用的是超长 ms，不动它。
  ipcMain.on("bubble:typed", () => {
    if (!bubbleSay || bubbleSay.ms >= 60000) return;
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(hideBubble, BUBBLE_HOLD_MS);
  });

  // A click dismisses it. If a chat/screen request is still in flight, abort it
  // so the pet is never stuck waiting on a slow or stalled network call.
  ipcMain.on("bubble:click", () => {
    if (chatAbort) chatAbort.abort();
    hideBubble();
  });

  ipcMain.handle("bubble:styles", () => ({ current: bubbleStyle(), styles: BUBBLE_STYLES, sample: character.bubbleSample }));

  ipcMain.on("bubble:set-style", (_e, id) => {
    // The id arrives from a renderer, so it is checked rather than trusted: it
    // becomes a class name in bubble.js and a value in config.json.
    if (!BUBBLE_STYLES.some((s) => s.id === id)) return;
    config.bubbleStyle = id;
    saveConfig();
    // Say something in the new style straight away. The chooser can show the
    // shape, but the reason to pick one is how it looks beside the pet, at the
    // size the pet will really use it.
    showBubble("换成这个样式啦～");
  });

  ipcMain.on("bubble:close-styles", () => {
    if (stylesWin && !stylesWin.isDestroyed()) stylesWin.close();
  });

  // The QR image lives inside the asar, so it is handed over as bytes and shown
  // through a blob: URL like every other image in the app.
  ipcMain.handle("tip:image", async () => {
    // APNG gives true alpha and better quality than GIF; GIF stays the shipped
    // default. The first file found wins, and the blob type follows it.
    for (const [file, mime] of [
      ["zanshang.apng", "image/apng"],
      ["zanshang.gif", "image/gif"],
      ["zanshang.png", "image/png"]
    ]) {
      try {
        return { bytes: new Uint8Array(await fsp.readFile(bundledAsset(file))), mime };
      } catch (_) {
        // Try the next format.
      }
    }
    return null;
  });

  ipcMain.on("tip:fit", (_e, height) => {
    if (!tipWin || tipWin.isDestroyed()) return;
    const next = Math.max(200, Math.ceil(Number(height) || 0));
    const bounds = tipWin.getBounds();
    if (Math.abs(bounds.height - next) < 2) return;
    tipWin.setBounds({ ...bounds, height: next });
  });

  ipcMain.on("tip:close", () => {
    if (tipWin && !tipWin.isDestroyed()) tipWin.close();
  });

  ipcMain.on("tip:open-author", () => {
    // A failure here is a missing browser or a blocked URL, neither of which is
    // worth interrupting someone who was only trying to look at a homepage.
    shell.openExternal(AUTHOR_URL).catch(() => {});
  });

  ipcMain.on("settings:close", () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
  });

  // --- quick ask ---
  ipcMain.on("ask:send", (_e, payload) => {
    noteInteraction();
    const text = typeof payload === "string" ? payload : String((payload && payload.text) || "");
    // An auto discussion can be interrupted without a window: say "停".
    if (chatAbort && duoRun && duoRun.running) {
      const stopWanted =
        text.trim().length <= 30 &&
        /别聊|不聊|不要聊|先停|停下|停一停|停止|够了|可以了|结束|算了|^停/.test(text);
      if (stopWanted) {
        closeAsk();
        stopDuoChat();
        return;
      }
    }
    // Refuse rather than swallow: the box stays open with the text still in it.
    if (chatAbort) {
      if (askWin && !askWin.isDestroyed()) askWin.webContents.send("ask:busy");
      return;
    }
    closeAsk();
    sendChat(text);
  });

  ipcMain.on("ask:close", () => closeAsk());
  ipcMain.on("ask:open-settings", () => {
    closeAsk();
    openSettings(false);
  });

}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  console.error("[pet] 已有实例在运行（单实例锁被占用），本次启动退出");
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      hidden = false;
      if (!fullscreenActive) win.showInactive();
      refreshTray();
    }
  });

  app.whenReady().then(async () => {
    await loadConfig();

    // 首次启动先选语言；老用户没有这个字段就按中文继续。
    if (!config.language) {
      if (config.firstRunDone) {
        config.language = "zh";
      } else {
        const pick = dialog.showMessageBoxSync({
          type: "question",
          title: "Language / 语言 / 言語",
          message: "Choose the language she speaks\n选择她说话的语言\n話す言語を選んでね",
          buttons: ["中文", "English", "日本語"],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        });
        config.language = ["zh", "en", "ja"][pick] || "zh";
      }
      await saveConfig();
    }
    await loadChatHistory();
    await loadMemory();
    await schedule.load(app.getPath("userData"));
    scheduleNextReminder();
    messagesSinceSummary = 0;

    // Only microphone access is ever granted; the pet has no use for the rest.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === "media");
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");

    // Auto-start is on by default: a desktop pet you have to launch by hand
    // every morning is a pet you stop using. Applied once, ever — after this
    // the menu switch is the only thing that changes it, so turning it off
    // sticks instead of being re-enabled on the next launch.
    if (!config.autoStartInitialized) {
      config.autoStartInitialized = true;
      saveConfig();
      setAutoStart(true);
    }

    if (Number.isFinite(config.petSize)) {
      petSize = Math.max(MIN_SIZE_PX, Math.min(MAX_SIZE_PX, config.petSize));
    }
    registerIpc();
    await refreshCatalog();
    createPetWindow();
    startFullscreenWatch();

    // Idle chatter, wandering and the cursor watcher start with the window:
    // all of them end up calling setExpression, which needs a pet to draw on.
    scheduleIdleChat();
    scheduleWander();
    scheduleJournal();
    setInterval(watchCursor, 220);
    setInterval(checkSitting, 60 * 1000);
    setInterval(checkReminders, REMINDER_CHECK_MS);

    // Created topmost, but Windows can drop it back out of the topmost band
    // behind our back — see holdPetOnTop.
    setInterval(holdPetOnTop, TOPMOST_REASSERT_MS);

    tray = new Tray(trayIconImage());
    tray.setToolTip(character.name + " · " + APP_NAME);
    refreshTray();
    tray.on("click", () => toggleHidden());
    startDuoService();

    // Tell a first-time user how to reach the menu. Nothing else in the app
    // hints that a right-click or a tray icon exists, and without this the pet
    // reads as an unclosable thing stuck on the desktop.
    //
    // This used to be a tray balloon. The speech bubble says the same thing and
    // says it next to the pet, which is where the user is already looking, and
    // it can be drawn in the app's own blue instead of whatever Windows decides
    // a balloon should look like. The balloon is gone rather than kept
    // alongside: two notices at once, both explaining the same thing, is worse
    // than either one on its own.
    if (!config.firstRunDone) {
      config.firstRunDone = true;
      saveConfig();
      startGreeting();
    } else {
      // The arrival animation is a greeting, not a loop: after one pass she
      // settles into the idle face.
      setTimeout(() => {
        if (!greetingPending) expressIdle();
      }, 4200);
    }

    // Today's spend only means anything if the balance is sampled through the
    // day, and a desktop pet already runs all day. Ten minutes catches each
    // drop and is rare enough to stay out of the way. This is also the only
    // network traffic the app generates on its own, and it stays silent until
    // the user has saved an API key.
    const pollBalance = () => {
      if (hasApiKey()) showBalance({ silent: true });
    };
    setTimeout(pollBalance, 20000);
    setInterval(pollBalance, BALANCE_POLL_MS);

  });

  app.on("before-quit", () => {
    if (fullscreenWatch) {
      fullscreenWatch.kill();
      fullscreenWatch = null;
    }
    if (duoRun && duoRun.running) {
      try { duoRun.controller.abort(); } catch (_) {}
    }
    if (duoGuestTurnController) {
      try { duoGuestTurnController.abort(); } catch (_) {}
    }
    if (duo) {
      duo.stop().catch(() => {});
      duo = null;
    }
  });

  app.on("window-all-closed", () => {
    // The pet window is the app; closing it means quitting.
    if (quitting) app.quit();
  });
}
