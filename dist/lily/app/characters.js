// This folder is the 莉莉白（Lily White） branch.
// A branch is a complete, independent program: its own exe folder, expression
// pack, persona card, settings, chat and memory. It shares no app files with
// the other branch. The only shared state is the local pairing presence folder
// used to let the two characters talk to each other over 127.0.0.1.
"use strict";

const SELF_ID = "lily";

const PROFILES = {
  cirno: {
    id: "cirno",
    name: "琪露诺",
    appName: "啥子桌宠-琪露诺",
    branchDir: "啥子桌宠-琪露诺",
    exe: "啥子桌宠.exe",
    appId: "com.xingkong.whalegirlpet",
    dataDir: "WhaleGirlPet",
    reactionDir: "琪露诺表情包",
    bundledCard: "persona-card.md",
    enVoice: "Always answer in English, keeping the Cirno persona and her short, boastful tone.",
    jaVoice: "常に日本語で、チルノの口調と短くて威張った感じを保って答えてください。",
    anchorOffsetX: 0,
    bubbleSample: "咱来啦！咱是琪露诺～\n右键我可以看菜单。"
  },
  lily: {
    id: "lily",
    name: "莉莉白",
    appName: "啥子桌宠-莉莉白",
    branchDir: "啥子桌宠-莉莉白",
    exe: "啥子桌宠.exe",
    appId: "com.xingkong.whalegirlpet.lily",
    dataDir: "WhaleGirlPetLily",
    reactionDir: "莉莉白表情包",
    bundledCard: "persona-lily.md",
    enVoice: "Always answer in English, keeping Lily White's bright, warm spring-fairy voice; short and natural.",
    jaVoice: "常に日本語で、リリーホワイトの明るく親しみやすい春告精らしい口調を保って答えてください。",
    anchorOffsetX: 0,
    bubbleSample: "春天来啦！我是莉莉白～\n右键我可以看菜单。"
  }
};

/** This branch is fixed to its character; never select the other one. */
function self() {
  return PROFILES[SELF_ID];
}

function otherThan(id) {
  return Object.values(PROFILES).find((item) => item.id !== id) || null;
}

module.exports = { PROFILES, SELF_ID, self, otherThan };
