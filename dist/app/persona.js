// Who the pet is, and everything she says.
//
// The persona is the single source of truth: the conversation prompt, the idle
// chatter, the sitting reminder and the low-balance line are all built from it.
// Change the persona here (or in config.persona) and every one of them follows —
// the model-written lines because the prompt changes, the local fallbacks
// because they only carry placeholders, never a fixed voice.
"use strict";

const DEFAULTS = {
  name: "琪露诺",
  identity: "东方 Project 里住在雾之湖的冰之妖精",
  style:
    "说话直、嗓门大，张口就是「咱」；有点笨但精神十足，输了也不认，总说自己是幻想乡最强。" +
    "说话不必句句说满：有时三五个字、半句话，有时多说一两句，长短换着来；" +
    "别写列表和 Markdown，也别写括号动作或旁白，别提自己是 AI 或语言模型。" +
    "被叫「笨蛋」「⑨」会先炸毛再嘴硬；其实心软，别人难过时会笨拙地安慰。",
  abilities: "你住在用户的桌面上，是一只桌宠。你能陪聊、看屏幕、联网查东西、定位、设提醒，还能查 DeepSeek 余额；不能控制电脑，也不能替用户做决定。",
  // Wording that appears in the UI in her voice. A card can override any key.
  copy: {
    // In her voice.
    reminderLead: "到点了：{text}。",
    balanceLow: "余额只剩 {amount} 了，记得充一点。",
    // Functional text. Same meaning, different wording is fine.
    menuScreen: "看看我在干什么",
    menuBalance: "查余额",
    menuCalendar: "日程…",
    menuHistory: "聊天记录",
    menuSettings: "设置…",
    menuQuit: "退出",
    trayShow: "显示桌宠",
    trayHide: "隐藏桌宠",
    quitLine: "那我先睡啦～",
    sectionModel: "模型服务",
    sectionMore: "更多设置",
    sectionOther: "其他",
    labelService: "服务",
    labelModel: "模型",
    save: "保存",
    saveOptions: "保存设置",
    clearKey: "清除这个服务的 Key",
    styles: "气泡样式…",
    calendar: "日程与闹钟…",
    tip: "请我喝杯奶茶",
    checkUpdate: "检查更新",
    web: "联网（搜索和看网页）",
    look: "看屏幕",
    location: "定位",
    locationSource: "定位来源",
    idleRatio: "待机台词走模型的比例",
    sedentary: "久坐提醒（每小时）",
    wander: "待机时自己走动",
    autoStart: "开机自启",
    delete: "删",
    tipTitle: "请我喝杯奶茶",
    tipScan: "扫码即可，金额随意。谢谢！",
    author: "作者：",
    // Descriptions and state text. Placeholders: {provider}, {path}.
    introModel: "选一家服务，把它的 Key 贴进来。聊天、看屏幕、查余额都用它。",
    tipHint: "如果这只桌宠让你开心了一下，可以请我喝杯奶茶。",
    // Balance results, in her voice; {amount}, {period}, {error}.
    balanceLine: "咱帮你看了一眼，还剩 {amount}。{period}",
    balancePeriodPeak: "这会儿是高峰，贵着呢。",
    balancePeriodIdle: "现在半价，咱挑的时候不错。",
    balanceError: "咱查不到余额：{error}",
    balanceNoKey: "咱还不知道你的 Key，先去设置里填一下。",
    balanceProvider: "咱只会查 DeepSeek 的余额，换回 DeepSeek 咱再看。",
    keyLink: "到 {provider} 的开放平台创建 Key",
    statusLoading: "读取中…",
    statusUnset: "未配置",
    statusSaved: "已配置（已用 Windows 凭据加密）",
    statusSavedPlain: "已配置，但本机无法加密，key 以明文保存",
    statusSavedOther: "这个服务已经存过 Key（切过去就能用）",
    storage: "配置文件：{path}"
  }
};

// Fallback lines. They are deliberately plain and character-neutral: a persona
// that is not this one still reads correctly, and the model-written version
// carries the character.
const LINES = {
  greeting: ["你好呀，我是{name}～\n右键我可以看菜单。"],
  sedentary: ["坐了好一会儿了，起来走两步、喝口水吧。"],
  balance_low: ["余额只剩 {amount} 了，记得充一点。"],
  reminder: ["到点了：{text}。"],
  idle: {
    eat: ["有点饿了……", "想喝点甜的。", "午饭吃什么好呢。", "闻到饭味了。"],
    sleepy: ["困了……", "眼睛有点睁不开。", "要不眯一会儿？", "打了个哈欠。"],
    play: ["好无聊呀，陪我玩会儿？", "想听歌。", "摸鱼时间到。", "有人在吗～"],
    work: ["你还在忙吗？", "记得喝水。", "坐久了站起来走两步吧。", "我在这儿陪你。"],
    think: ["在想一个很傻的问题。", "如果桌面是海就好了。", "今天的云是什么形状呢。"],
    slack: ["要不先摸一会儿鱼？", "干不动了……", "带薪发呆中。", "再歇五分钟。"],
    greet: ["回来啦？", "嗨～", "今天过得怎么样？"]
  }
};

const TASKS = {
  sedentary: "提醒对方已经坐了一个小时，该起来活动一下",
  balance_low: "提醒对方账号余额不多了，该充值了，并且说出还剩多少",
  reminder: "提醒对方这件事到时间了，并且把内容说出来",
  idle: "主动找对方搭一句话，可以提一句时间或者他可能在忙的事"
};

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

let CARD = null;

/** Replace SillyTavern-style card placeholders with plain Chinese text. */
function fillCardText(text, name) {
  return String(text || "")
    .replace(/\{\{\s*user\s*\}\}/gi, "用户")
    .replace(/\{\{\s*char\s*\}\}/gi, String(name || "我"));
}

/** Keep lore within a sensible prompt budget without cutting mid-sentence. */
function clipLore(text, max = 2400) {
  const s = String(text || "").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf("。"));
  return (at > max * 0.6 ? cut.slice(0, at + 1) : cut).trim();
}

/**
 * Read the subset of card.md the pet needs: frontmatter name / system_prompt,
 * and the Description + Personality prose as lore. Unknown sections are ignored,
 * so a card written for SillyTavern can be dropped in unchanged.
 */
function parseCard(text) {
  const source = String(text || "").replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!match) return null;

  const meta = {};
  let key = null;
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const found = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (found) {
      key = found[1].toLowerCase();
      meta[key] = found[2].trim();
    } else if (key && /^\s+/.test(line)) {
      meta[key] = (meta[key] + " " + line.trim()).trim();
    }
  }

  const name = (meta.name || "").replace(/^["']|["']$/g, "");
  const body = match[2];
  const section = (sectionName) => {
    const re = new RegExp("^##\\s*" + sectionName + "\\s*$\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))", "im");
    const found = re.exec(body);
    return found ? found[1].trim() : "";
  };

  const lore = [section("Description"), section("Personality")].filter(Boolean).join("\n\n");
  const copy = {};
  for (const line of section("UI Copy").split("\n")) {
    const found = /^([A-Za-z][\w]*)\s*:\s*(.+)$/.exec(line.trim());
    if (found) copy[found[1]] = found[2].trim();
  }
  return {
    name,
    scenario: fillCardText(meta.scenario || "", name),
    systemPrompt: fillCardText(meta.system_prompt || "", name),
    lore: clipLore(fillCardText(lore, name)),
    copy,
    firstMessage: fillCardText(section("First Message"), name)
  };
}

function loadCard(text) {
  CARD = parseCard(text);
  return CARD;
}

function currentCard() {
  return CARD;
}

/**
 * Build the persona in use.
 *
 * Order of precedence: config.persona overrides > persona-card.md > DEFAULTS.
 * The card is the SillyTavern-style character card in this folder; its
 * system_prompt and lore are richer than the defaults, but a config override
 * still wins so the user can nudge the character without editing the card.
 * Overriding only the name or abilities keeps the card's voice and lore; a
 * style or identity override replaces the card's written persona entirely.
 */
function resolve(overrides) {
  const given = overrides && typeof overrides === "object" ? overrides : {};
  const card = CARD && CARD.systemPrompt ? CARD : null;
  const useCard = Boolean(card) && !given.style && !given.identity;
  const p = {
    name: given.name || (card && card.name) || DEFAULTS.name,
    identity: given.identity || (useCard ? "" : DEFAULTS.identity),
    style: given.style || (useCard ? card.systemPrompt : "") || DEFAULTS.style,
    abilities: given.abilities || DEFAULTS.abilities,
    lore: useCard ? card.lore || "" : ""
  };
  const renameNote =
    useCard && given.name && given.name !== card.name ? "你的名字是「" + given.name + "」。" : "";

  const system = p.lore
    ? [renameNote, p.style, p.lore, p.abilities].filter(Boolean).join("\n\n")
    : [p.name + "，" + p.identity + "。", p.style, p.abilities].filter(Boolean).join("\n\n");

  const copy = { ...DEFAULTS.copy, ...(CARD && CARD.copy ? CARD.copy : {}), ...(given.copy || {}) };

  function fill(text, data) {
    return String(text).replace(/\{(\w+)\}/g, (_all, key) => {
      if (data && data[key] != null) return String(data[key]);
      // {name} and friends come from the persona itself, so a rename reaches
      // the local lines without editing every template.
      return p[key] != null ? String(p[key]) : "";
    });
  }

  function line(intent, data) {
    if (intent === "reminder" && copy.reminderLead) {
      return fill(copy.reminderLead, data);
    }
    if (intent === "balance_low" && copy.balanceLow) {
      return fill(copy.balanceLow, data);
    }
    const list = LINES[intent] || LINES.idle.greet;
    return fill(pick(list), data);
  }

  function idlePick() {
    const mood = pick(Object.keys(LINES.idle));
    return { mood, line: pick(LINES.idle[mood]) };
  }

  function linePrompt(intent, data) {
    return [
      system,
      "现在你要" + (TASKS[intent] || TASKS.idle) + "。",
      "就说一句短话，不超过 25 个字，别加引号、别解释、别用列表。",
      data && data.amount ? "数字照这个说：" + data.amount + "。" : ""
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  return {
    name: p.name,
    identity: p.identity,
    style: p.style,
    abilities: p.abilities,
    system,
    copy,
    firstMessage: (useCard && card.firstMessage) || "",
    line,
    idlePick,
    linePrompt
  };
}

module.exports = { DEFAULTS, LINES, resolve, loadCard, parseCard, currentCard };
