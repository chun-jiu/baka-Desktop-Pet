// Settings window.
//
// The key section is provider-first: pick a service, pick its model, paste its
// key. Keys are stored per service in main, so switching back does not mean
// pasting again.
"use strict";

const statusEl = document.getElementById("status");
const storageEl = document.getElementById("storage");
const providerEl = document.getElementById("provider");
const modelEl = document.getElementById("model");
const modelListEl = document.getElementById("model-list");
const baseUrlField = document.getElementById("base-url-field");
const baseUrlEl = document.getElementById("base-url");
const keyEl = document.getElementById("key");
const saveBtn = document.getElementById("save");
const clearBtn = document.getElementById("clear");
const toastEl = document.getElementById("toast");
const keyLinkEl = document.getElementById("key-link");
const providerNoteEl = document.getElementById("provider-note");

const optWeb = document.getElementById("opt-web");
const optVision = document.getElementById("opt-vision");
const optLocation = document.getElementById("opt-location");
const optLocationSource = document.getElementById("opt-location-source");
const optIdleRatio = document.getElementById("opt-idle-ratio");
const optIdleRatioValue = document.getElementById("opt-idle-ratio-value");
const optSedentary = document.getElementById("opt-sedentary");
const optWander = document.getElementById("opt-wander");
const optAutoStart = document.getElementById("opt-autostart");
const saveOptionsBtn = document.getElementById("save-options");
const optionsToastEl = document.getElementById("options-toast");

const languageEl = document.getElementById("language");

const openTipBtn = document.getElementById("open-tip");
const openCalendarBtn = document.getElementById("open-calendar");
const checkUpdateBtn = document.getElementById("check-update");
const openStylesBtn = document.getElementById("open-styles");
const updateNowBtn = document.getElementById("update-now");
const updateStatusEl = document.getElementById("update-status");
const aboutEl = document.getElementById("about");

const timers = new Map();
let state = null;
let uiCopy = {};
const copyEls = document.querySelectorAll("[data-copy]");

/** Text from the persona card; anything missing keeps its markup. */
function applyCopy(copy) {
  if (!copy) return;
  uiCopy = copy;
  for (const el of copyEls) {
    const key = el.dataset.copy;
    if (copy[key]) el.textContent = copy[key];
  }
}

/** A card string with {name} placeholders filled in. */
function phrase(key, fallback, values = {}) {
  let text = uiCopy[key] || fallback;
  for (const [name, value] of Object.entries(values)) {
    text = text.split("{" + name + "}").join(value);
  }
  return text;
}

function toast(el, text, bad) {
  el.textContent = text;
  el.classList.toggle("bad", Boolean(bad));
  el.classList.add("show");
  clearTimeout(timers.get(el));
  timers.set(el, setTimeout(() => el.classList.remove("show"), 2800));
}

function providerById(id) {
  return (state && state.providers ? state.providers : []).find((p) => p.id === id) || null;
}

// Only the newest live-model request may touch the list: switching services
// quickly otherwise lets an old answer overwrite the new service's models.
let modelRequest = 0;

function fillModelOptions(names) {
  modelListEl.textContent = "";
  const seen = new Set();
  for (const name of names || []) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const option = document.createElement("option");
    option.value = name;
    modelListEl.append(option);
  }
}

/** Ask the service what it serves, and keep the table's list until it answers. */
async function refreshModelOptions(provider) {
  const request = ++modelRequest;
  let result = null;
  try {
    result = await window.petHost.listModels({
      providerId: provider.id,
      baseUrl: provider.id === "custom" ? baseUrlEl.value.trim() : "",
      key: keyEl.value.trim()
    });
  } catch (_) {
    return;
  }
  if (request !== modelRequest || providerEl.value !== provider.id) return;
  if (result && Array.isArray(result.models) && result.models.length > 0) fillModelOptions(result.models);
}

function renderProviderFields(provider) {
  if (!provider) return;
  modelEl.placeholder = provider.model || "模型名";
  modelEl.value = provider.id === state.provider.id ? state.provider.model : "";
  fillModelOptions(provider.models || []);
  const current = provider.id === state.provider.id;

  // Only 「自定义」 has no address of its own; every named service takes the
  // one in the table, so there is no override box to fill in.
  baseUrlField.hidden = provider.id !== "custom";
  baseUrlEl.placeholder = "https://example.com/v1";
  baseUrlEl.value = provider.id === "custom" && current ? state.provider.baseUrl || "" : "";

  const saved = Boolean(state.savedKeys && state.savedKeys[provider.id]);
  keyEl.placeholder = saved ? "已保存，留空则不改动" : provider.keyHint || "粘贴 API Key";
  clearBtn.disabled = !saved;
  if (saved && current) {
    statusEl.textContent = state.encrypted
      ? phrase("statusSaved", "已配置（已用 Windows 凭据加密）")
      : phrase("statusSavedPlain", "已配置，但本机无法加密，key 以明文保存");
    statusEl.classList.toggle("warn", !state.encrypted);
  } else if (saved) {
    statusEl.textContent = phrase("statusSavedOther", "这个服务已经存过 Key（切过去就能用）");
    statusEl.classList.remove("warn");
  } else {
    statusEl.textContent = phrase("statusUnset", "未配置");
    statusEl.classList.remove("warn");
  }

  keyLinkEl.hidden = !provider.keyUrl;
  keyLinkEl.textContent = provider.keyUrl
    ? phrase("keyLink", "到 {provider} 的开放平台创建 Key", { provider: provider.label })
    : "";
  keyLinkEl.dataset.url = provider.keyUrl || "";
  providerNoteEl.textContent = provider.note ? "　" + provider.note : "";
  // The online list replaces the table's list when the service answers.
  refreshModelOptions(provider);
}

function render(next) {
  state = next;
  providerEl.textContent = "";
  for (const item of state.providers || []) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.label;
    providerEl.append(option);
  }
  providerEl.value = state.provider.id;

  storageEl.textContent = phrase("storage", "配置文件：{path}", { path: state.configPath });

  const options = state.options || {};
  optWeb.checked = options.web !== false;
  optVision.checked = options.vision !== false;
  optLocation.checked = options.location !== false;
  optLocationSource.value = options.locationSource === "ip" ? "ip" : "system";
  optLocationSource.disabled = options.location === false;
  const ratio = Number.isFinite(Number(options.idleApiRatio)) ? Number(options.idleApiRatio) : 50;
  optIdleRatio.value = String(ratio);
  optIdleRatioValue.textContent = ratio + "%";
  optSedentary.checked = options.sedentaryReminder !== false;
  optWander.checked = options.wander !== false;
  optAutoStart.checked = options.autoStart === true;

  languageEl.value = state.language || "zh";
  aboutEl.textContent = "啥子桌宠 " + (state.version || "");

  renderProviderFields(providerById(state.provider.id));
}

async function refresh() {
  const next = await window.petHost.settingsState();
  render(next);
  return next;
}

optIdleRatio.addEventListener("input", () => {
  optIdleRatioValue.textContent = optIdleRatio.value + "%";
});

providerEl.addEventListener("change", () => {
  const provider = providerById(providerEl.value);
  if (!provider) return;
  // Show what saving would mean for this service before it is saved.
  modelEl.value = "";
  baseUrlEl.value = "";
  keyEl.value = "";
  renderProviderFields(provider);
});

keyLinkEl.addEventListener("click", () => {
  const url = keyLinkEl.dataset.url;
  if (url) window.petHost.openUrl(url);
});

saveBtn.addEventListener("click", async () => {
  const provider = providerById(providerEl.value);
  if (!provider) return;
  if (provider.id === "custom" && !baseUrlEl.value.trim()) {
    toast(toastEl, "自定义服务要填接口地址", true);
    baseUrlEl.focus();
    return;
  }
  await window.petHost.saveProvider({
    providerId: provider.id,
    model: modelEl.value.trim(),
    baseUrl: baseUrlEl.value.trim(),
    key: keyEl.value.trim()
  });
  keyEl.value = "";
  await refresh();
  toast(toastEl, "已保存");
});

clearBtn.addEventListener("click", async () => {
  const provider = providerById(providerEl.value);
  await window.petHost.clearProviderKey(provider ? provider.id : "");
  keyEl.value = "";
  await refresh();
  toast(toastEl, "已清除这个服务的 Key");
});

let modelRefreshTimer = null;
function scheduleModelRefresh() {
  clearTimeout(modelRefreshTimer);
  modelRefreshTimer = setTimeout(() => {
    const provider = providerById(providerEl.value);
    if (provider) refreshModelOptions(provider);
  }, 450);
}

keyEl.addEventListener("input", scheduleModelRefresh);
baseUrlEl.addEventListener("input", scheduleModelRefresh);
optLocation.addEventListener("change", () => {
  optLocationSource.disabled = !optLocation.checked;
});

saveOptionsBtn.addEventListener("click", async () => {
  const previousLanguage = (state && state.language) || "zh";
  const result = await window.petHost.saveOptions({
    web: optWeb.checked,
    vision: optVision.checked,
    location: optLocation.checked,
    locationSource: optLocationSource.value,
    idleApiRatio: Number(optIdleRatio.value),
    sedentaryReminder: optSedentary.checked,
    wander: optWander.checked,
    autoStart: optAutoStart.checked,
    language: languageEl.value
  });
  if (languageEl.value !== previousLanguage) {
    location.reload();
    return;
  }
  optLocationSource.disabled = result.location === false;
  optAutoStart.checked = result.autoStart === true;
  toast(optionsToastEl, "已保存");
});


openTipBtn.addEventListener("click", () => window.petHost.openTip());
openCalendarBtn.addEventListener("click", () => window.petHost.openCalendar());

openStylesBtn.addEventListener("click", () => window.petHost.openStyles());

checkUpdateBtn.addEventListener("click", async () => {
  checkUpdateBtn.disabled = true;
  updateNowBtn.hidden = true;
  updateStatusEl.textContent = "正在检查…";
  try {
    const result = await window.petHost.checkUpdate();
    if (!result.ok) {
      updateStatusEl.textContent = "检查失败：" + (result.error || "未知原因");
      return;
    }
    if (result.newer) {
      const mb = (Number(result.bytes) || 0) / 1024 / 1024;
      updateStatusEl.textContent =
        "发现 v" + result.latest + "（当前 " + result.current + "）：" +
        (result.files || 0) + " 个文件" + (mb > 0.1 ? "，" + mb.toFixed(1) + " MB" : "") +
        (result.notes ? "。 " + result.notes : "");
      updateStatusEl.classList.remove("link");
      updateStatusEl.onclick = null;
      updateNowBtn.hidden = false;
    } else {
      updateStatusEl.textContent = "已是最新版本（" + result.current + "）";
      updateStatusEl.classList.remove("link");
      updateStatusEl.onclick = null;
    }
  } finally {
    checkUpdateBtn.disabled = false;
  }
});

updateNowBtn.addEventListener("click", async () => {
  updateNowBtn.disabled = true;
  checkUpdateBtn.disabled = true;
  updateStatusEl.textContent = "正在下载…窗口会自己关掉再打开";
  try {
    const result = await window.petHost.updateApply();
    if (!result || !result.ok) {
      updateStatusEl.textContent = "更新失败：" + ((result && result.error) || "未知原因");
      updateNowBtn.disabled = false;
      checkUpdateBtn.disabled = false;
      return;
    }
    if (result.upToDate) {
      updateStatusEl.textContent = "已经是最新的了。";
      updateNowBtn.hidden = true;
      updateNowBtn.disabled = false;
      checkUpdateBtn.disabled = false;
      return;
    }
    updateStatusEl.textContent = "更新已下载，正在重启…";
  } catch (_) {
    updateStatusEl.textContent = "更新失败，稍后再试。";
    updateNowBtn.disabled = false;
    checkUpdateBtn.disabled = false;
  }
});

keyEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveBtn.click();
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.petHost.closeSettings();
});

window.petHost.onFocusKey(() => keyEl.focus());

window.petHost
  .uiCopy()
  .then((copy) => applyCopy(copy))
  .catch(() => {})
  .finally(() => {
    refresh().catch(() => {
      statusEl.textContent = "读取失败";
      statusEl.classList.add("warn");
    });
  });
