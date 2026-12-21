// Narrow bridge between the renderers and the main process.
//
// All the windows share this one preload. They run with contextIsolation on
// and no Node access, so window movement, menu commands, asset bytes and the
// API key all have to cross this boundary explicitly.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("petHost", {
  // --- pet window ---
  /** Move the window by a screen-space delta (CSS px == DIP). */
  drag: (dx, dy) => ipcRenderer.send("pet:drag", { dx, dy }),
  pointerDown: () => ipcRenderer.send("pet:pointer-down"),
  /** Tell main the pet is being carried, so it can change her face. */
  dragState: (dragging) => ipcRenderer.send("pet:drag-state", !!dragging),
  /** Resize the window, keeping the bottom-right corner pinned. */
  resize: (size) => ipcRenderer.send("pet:resize", size),
  /** Hand the main process a thumbnail so the tray can show the current skin. */
  setTrayIcon: (dataUrl) => ipcRenderer.send("pet:tray-icon", dataUrl),
  /** Pop the custom menu at the cursor. */
  contextMenu: () => ipcRenderer.send("pet:context-menu"),
  /** Skin + reaction catalog, read from the folders next to the app. */
  catalog: () => ipcRenderer.invoke("pet:catalog"),
  /**
   * One GIF's bytes. kind is "skin" (a = skin name, b = role) or "reaction"
   * (a = filename). Returns null when the file is missing.
   */
  asset: (kind, a, b) => ipcRenderer.invoke("pet:asset", kind, a, b),
  /** Commands issued from the menu or the tray. */
  onExec: (handler) => ipcRenderer.on("pet:exec", (_event, msg) => handler(msg)),

  // --- menu window ---
  onMenuItems: (handler) => ipcRenderer.on("menu:items", (_event, items) => handler(items)),
  /** Report the laid-out menu size so main can size and place the window. */
  menuSize: (size) => ipcRenderer.send("pet:menu-size", size),
  /** Activate a menu entry. `id` is a string, or null to just dismiss. */
  menuCommand: (id) => ipcRenderer.send("pet:menu-command", id),
  menuReady: () => ipcRenderer.send("pet:menu-ready"),
  closeMenu: () => ipcRenderer.send("pet:menu-close"),

  // --- settings ---
  settingsState: () => ipcRenderer.invoke("settings:state"),
  /** Pick a service, its model and (optionally) its key in one go. */
  saveProvider: (payload) => ipcRenderer.invoke("settings:save-provider", payload),
  /** Live model list for a service; falls back to the table in main. */
  listModels: (payload) => ipcRenderer.invoke("settings:models", payload),
  clearProviderKey: (providerId) => ipcRenderer.invoke("settings:clear-provider-key", providerId),
  updateApply: () => ipcRenderer.invoke("update:apply"),
  relaunch: () => ipcRenderer.send("app:relaunch"),
  /** Open a provider's key page; main checks the URL against the table. */
  openUrl: (url) => ipcRenderer.send("settings:open-url", url),
  saveOptions: (payload) => ipcRenderer.invoke("settings:save-options", payload),
  checkUpdate: () => ipcRenderer.invoke("settings:check-update"),
  openTip: () => ipcRenderer.send("settings:open-tip"),
  openStyles: () => ipcRenderer.send("settings:open-styles"),
  openCalendar: () => ipcRenderer.send("settings:open-calendar"),
  uiCopy: () => ipcRenderer.invoke("ui:copy"),
  chatLog: () => ipcRenderer.invoke("chat:log"),
  chatClear: () => ipcRenderer.invoke("chat:clear"),
  chatCompress: () => ipcRenderer.invoke("chat:compress"),
  closeChatLog: () => ipcRenderer.send("chatlog:close"),
  calendarList: () => ipcRenderer.invoke("calendar:list"),
  calendarRemove: (id) => ipcRenderer.invoke("calendar:remove", id),
  journalNow: () => ipcRenderer.invoke("calendar:journal-now"),
  onCalendarChanged: (fn) => ipcRenderer.on("calendar:changed", () => fn()),
  showBalance: () => ipcRenderer.send("settings:balance"),
  /** Open a GitHub release page in the browser. */
  openRelease: (url) => ipcRenderer.send("settings:open-release", url),
  closeSettings: () => ipcRenderer.send("settings:close"),

  // --- speech bubble ---
  /** Text to say, plus how big to draw it and which side of the pet it is on. */
  onBubbleShow: (handler) => ipcRenderer.on("bubble:show", (_event, msg) => handler(msg)),
  /** Start the entrance — sent only once the window is actually on screen. */
  onBubblePop: (handler) => ipcRenderer.on("bubble:pop", () => handler()),
  /** Report the drawn size so main can size and place the window. */
  bubbleSize: (size) => ipcRenderer.send("bubble:size", size),
  bubbleTyped: () => ipcRenderer.send("bubble:typed"),
  bubbleReady: () => ipcRenderer.send("bubble:ready"),
  /** A click on the bubble dismisses it. */
  bubbleClick: () => ipcRenderer.send("bubble:click"),

  // --- bubble style chooser ---
  bubbleStyles: () => ipcRenderer.invoke("bubble:styles"),
  setBubbleStyle: (id) => ipcRenderer.send("bubble:set-style", id),
  closeBubbleStyles: () => ipcRenderer.send("bubble:close-styles"),

  // --- tip window ---
  tipImage: () => ipcRenderer.invoke("tip:image"),
  fitTip: (height) => ipcRenderer.send("tip:fit", height),
  closeTip: () => ipcRenderer.send("tip:close"),
  /** Open the author's page. The URL lives in main, not here. */
  openAuthorPage: () => ipcRenderer.send("tip:open-author"),
  onFocusKey: (handler) => ipcRenderer.on("settings:focus-key", () => handler()),

  // --- quick ask ---
  /** A click on the pet opens the one-line box under it. */
  petAsk: () => ipcRenderer.send("pet:ask"),
  /** Send what was typed; main closes the box and answers in the bubble. */
  askSend: (text) => ipcRenderer.send("ask:send", text),
  /** The little gear opens settings directly from the input box. */
  askOpenSettings: () => ipcRenderer.send("ask:open-settings"),
  askClose: () => ipcRenderer.send("ask:close"),
  onAskFocus: (handler) => ipcRenderer.on("ask:focus", () => handler()),
  /** Current character name + whether the other character is online. */
  onAskInfo: (handler) => ipcRenderer.on("ask:info", (_event, info) => handler(info)),
  /** The pair's online state (used by the ask box to say who will pick up). */
  onDuoState: (handler) => ipcRenderer.on("duo:state", (_event, state) => handler(state)),
  /** The pet is still answering the previous line. */
  onAskBusy: (handler) => ipcRenderer.on("ask:busy", () => handler()),

  /** Always-on listening: main turns it on and off with the menu switch. */
  /** A sentence the always-on listener recognised. */
  /** The ask box opens on top of the always-on listener: pause it while typing. */
  /** The answer is done; the follow-up window starts counting. */
  /** A reply is in flight; the listener must not capture over it. */
  /** Typed, not streamed: the bubble reveals it character by character. */
  onBubbleType: (handler) => ipcRenderer.on("bubble:type", (_event, msg) => handler(msg)),

  /** One 16 kHz mono WAV; resolves with the recognised text. */

});
