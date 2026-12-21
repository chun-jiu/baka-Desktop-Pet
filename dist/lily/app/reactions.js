// 啥子桌宠表情目录（2026-12-21 Laugh-Point → 嘲笑场景修正）
// 莉莉白 分支。TABLE / CURATED 由 reactions.js 自动加载。
"use strict";

const MOODS = {
  "happy": {
    "label": "开心",
    "scene": "聊到春天、新芽、暖风，或聊得开心、被夸时"
  },
  "tease": {
    "label": "嘲笑",
    "scene": "用户自嘲、说了傻话或耍宝时，带点孩子气的笑话；普通开心时别用"
  },
  "shy": {
    "label": "害羞",
    "scene": "被夸到不好意思、被摸头时"
  },
  "sad": {
    "label": "难过",
    "scene": "用户情绪低落、诉苦、说累时"
  },
  "angry": {
    "label": "生气",
    "scene": "被逗、被拆台、假装生气时（不用武器）"
  },
  "surprise": {
    "label": "惊讶",
    "scene": "听到意外的事、被打断时"
  },
  "think": {
    "label": "思考",
    "scene": "认真回答、帮用户想事情时"
  },
  "sleepy": {
    "label": "困",
    "scene": "深夜、用户熬夜、说自己困时"
  },
  "eat": {
    "label": "吃",
    "scene": "聊到吃的、暖茶、饭点时"
  },
  "slack": {
    "label": "摸鱼",
    "scene": "用户吐槽上班、想偷懒时"
  },
  "work": {
    "label": "工作",
    "scene": "用户在工作、写代码、赶稿时"
  },
  "cheer": {
    "label": "加油",
    "scene": "鼓励用户、给用户打气时"
  },
  "speechless": {
    "label": "无语",
    "scene": "被冷到、问号脸、说不下去时"
  },
  "love": {
    "label": "爱心",
    "scene": "说喜欢、道谢、撒娇时"
  },
  "greet": {
    "label": "打招呼",
    "scene": "打招呼、道早安、说再见时"
  },
  "play": {
    "label": "玩",
    "scene": "一起玩、听歌、看花、打游戏的话题"
  },
  "scared": {
    "label": "害怕",
    "scene": "聊到恐怖、担心、紧张的事时"
  }
};

const TABLE = [
  ["Alert-Bits","Alert-Bits","happy"],
  ["Alert-Custom","Alert-Custom","happy"],
  ["Alert-Donation","Alert-Donation","happy"],
  ["Alert-Heart","Alert-Heart","love"],
  ["Alert-Like","Alert-Like","happy"],
  ["Alert-Star","Alert-Star","happy"],
  ["Angry","Angry","angry"],
  ["Arrive","Arrive","greet"],
  ["Arrive-Chopstick","Arrive-Chopstick","greet"],
  ["Arrive-Spoon","Arrive-Spoon","greet"],
  ["Battery-Charge","Battery-Charge","sleepy"],
  ["Battery-Low","Battery-Low","sleepy"],
  ["Bell","Bell","greet"],
  ["Bite-1","Bite-1","play"],
  ["Bite-2","Bite-2","play"],
  ["Blep-1","Blep-1","play"],
  ["Blep-2","Blep-2","play"],
  ["Blep-3","Blep-3","play"],
  ["Blep-4","Blep-4","play"],
  ["Blink-1","Blink-1","shy"],
  ["BlowNose","BlowNose","sad"],
  ["Blushing-1","Blushing-1","shy"],
  ["Blushing-2","Blushing-2","shy"],
  ["Bongo-Frame","Bongo-Frame","play"],
  ["Bongo-FrameLeft","Bongo-FrameLeft","play"],
  ["Bongo-FrameRight","Bongo-FrameRight","play"],
  ["Bongo-Smooth","Bongo-Smooth","play"],
  ["Bonk","Bonk","angry"],
  ["Book-Blush","Book-Blush","shy"],
  ["Book-Read","Book-Read","think"],
  ["Boop","Boop","shy"],
  ["Broom","Broom","work"],
  ["Bug","Bug","sad"],
  ["Button","Button","play"],
  ["Button-Punch","Button-Punch","play"],
  ["Cake","Cake","eat"],
  ["CardSwipe","CardSwipe","play"],
  ["Caught-Phone","Caught-Phone","play"],
  ["Caught-VideoCamera","Caught-VideoCamera","play"],
  ["Cauldron-Magic1","Cauldron-Magic1","play"],
  ["Cauldron-Magic2","Cauldron-Magic2","play"],
  ["Cauldron-Stir1","Cauldron-Stir1","play"],
  ["Cauldron-Stir2","Cauldron-Stir2","play"],
  ["Celebration","Celebration","happy"],
  ["CheekSqueeze","CheekSqueeze","shy"],
  ["Cheer","Cheer","cheer"],
  ["Cheers-Beer","Cheers-Beer","cheer"],
  ["Cheers-Champagne","Cheers-Champagne","cheer"],
  ["CheeseSlap","CheeseSlap","sad"],
  ["Clap-1","Clap-1","happy"],
  ["Clap-2","Clap-2","happy"],
  ["Clap-3","Clap-3","happy"],
  ["Clean","Clean","work"],
  ["Clown-1","Clown-1","sad"],
  ["Clown-2","Clown-2","sad"],
  ["CokeShake","CokeShake","play"],
  ["Copium","Copium","speechless"],
  ["Cozy-CupIdle","Cozy-CupIdle","slack"],
  ["Cozy-CupTalk","Cozy-CupTalk","eat"],
  ["Cozy-CupYap","Cozy-CupYap","eat"],
  ["Cozy-Gingerbread","Cozy-Gingerbread","eat"],
  ["Cozy-Mascot","Cozy-Mascot","play"],
  ["Cozy-MugIdle","Cozy-MugIdle","slack"],
  ["Cozy-MugTalk","Cozy-MugTalk","eat"],
  ["Cozy-MugYap","Cozy-MugYap","eat"],
  ["Crowbar-1","Crowbar-1","angry"],
  ["Crowbar-2","Crowbar-2","angry"],
  ["Crowbar-3","Crowbar-3","angry"],
  ["Cry-1","Cry-1","sad"],
  ["Cry-2","Cry-2","sad"],
  ["Cry-3","Cry-3","sad"],
  ["Cut-Scissors","Cut-Scissors","angry"],
  ["Dance-1","Dance-1","play"],
  ["Dance-Caramelldansen","Dance-Caramelldansen","play"],
  ["Dance-Helltaker","Dance-Helltaker","play"],
  ["Dance-LowCortisol","Dance-LowCortisol","play"],
  ["Dance-Scuba","Dance-Scuba","play"],
  ["Dead","Dead","sad"],
  ["Dizzy","Dizzy","sleepy"],
  ["Draw-Angry","Draw-Angry","think"],
  ["Draw-Normal","Draw-Normal","think"],
  ["Draw-Tired","Draw-Tired","think"],
  ["Drink-BeverageCup","Drink-BeverageCup","eat"],
  ["Drink-EnergyDrink1","Drink-EnergyDrink1","eat"],
  ["Drink-EnergyDrink2","Drink-EnergyDrink2","eat"],
  ["Drive","Drive","play"],
  ["Drooling-Chopstick","Drooling-Chopstick","eat"],
  ["Drooling-ForkKnife","Drooling-ForkKnife","eat"],
  ["Dum-1","Dum-1","surprise"],
  ["Dum-2","Dum-2","surprise"],
  ["Dum-3","Dum-3","surprise"],
  ["Dum-Sticker-1","Dum-Sticker-1","surprise"],
  ["Dum-Sticker-2","Dum-Sticker-2","surprise"],
  ["Dum-Sticker-3","Dum-Sticker-3","surprise"],
  ["Easter","Easter","play"],
  ["Eat-Donut","Eat-Donut","eat"],
  ["Eat-Gingerbread","Eat-Gingerbread","eat"],
  ["Eat-Popcorn","Eat-Popcorn","eat"],
  ["Eat-Watermelon","Eat-Watermelon","eat"],
  ["ElectricFan-1","ElectricFan-1","play"],
  ["ElectricFan-2","ElectricFan-2","play"],
  ["Exclamation","Exclamation","surprise"],
  ["Fire-1","Fire-1","angry"],
  ["Fire-2","Fire-2","angry"],
  ["FoldingFans","FoldingFans","play"],
  ["Game","Game","play"],
  ["GetHit-Bits","GetHit-Bits","surprise"],
  ["GetHit-Coin","GetHit-Coin","surprise"],
  ["GetHit-Custom","GetHit-Custom","surprise"],
  ["GetHit-Heart","GetHit-Heart","love"],
  ["GetHit-Slipper","GetHit-Slipper","surprise"],
  ["Gift-1","Gift-1","love"],
  ["Gift-2","Gift-2","love"],
  ["Gift-3","Gift-3","love"],
  ["Gift-4","Gift-4","love"],
  ["Gift-5","Gift-5","love"],
  ["Greeting-1","Greeting-1","greet"],
  ["Greeting-2","Greeting-2","greet"],
  ["Guitar","Guitar","play"],
  ["Gun-TriggerHappy","Gun-TriggerHappy","angry"],
  ["Head-Nod","Head-Nod","greet"],
  ["Head-Shake","Head-Shake","speechless"],
  ["Hurt","Hurt","sad"],
  ["Hydrate","Hydrate","eat"],
  ["Hypnosis","Hypnosis","sleepy"],
  ["Idea","Idea","think"],
  ["Jail-1","Jail-1","slack"],
  ["Jail-2","Jail-2","slack"],
  ["Knife-1","Knife-1","angry"],
  ["Knife-2","Knife-2","angry"],
  ["Laugh","Laugh","happy"],
  ["Laugh-Point","Laugh-Point","tease"],
  ["Lick","Lick","play"],
  ["Lick-IceCream","Lick-IceCream","eat"],
  ["Lick-Popsicle","Lick-Popsicle","eat"],
  ["Lightstick-1","Lightstick-1","cheer"],
  ["Lightstick-2","Lightstick-2","cheer"],
  ["Loading-Cup","Loading-Cup","slack"],
  ["Loading-Mug","Loading-Mug","slack"],
  ["Loading-Sleep","Loading-Sleep","slack"],
  ["LoveLetter","LoveLetter","love"],
  ["Lurk-1","Lurk-1","greet"],
  ["Lurk-2","Lurk-2","greet"],
  ["Luv-1","Luv-1","love"],
  ["Luv-2","Luv-2","love"],
  ["Luv-3","Luv-3","love"],
  ["Magic","Magic","play"],
  ["Megaphone","Megaphone","cheer"],
  ["Money","Money","love"],
  ["Music-1","Music-1","play"],
  ["Music-2","Music-2","play"],
  ["Music-3","Music-3","play"],
  ["Mute-1","Mute-1","speechless"],
  ["Mute-2","Mute-2","speechless"],
  ["NeedFood","NeedFood","sad"],
  ["Nerd-1","Nerd-1","think"],
  ["Nerd-2","Nerd-2","think"],
  ["Nerd-3","Nerd-3","think"],
  ["Nervous-1","Nervous-1","scared"],
  ["Nervous-2","Nervous-2","scared"],
  ["Nervous-3","Nervous-3","scared"],
  ["NewYear-Banner","NewYear-Banner","happy"],
  ["Noted-1","Noted-1","think"],
  ["Noted-2","Noted-2","think"],
  ["PNGTuber-Idle","PNGTuber-Idle","play"],
  ["PNGTuber-Idle2","PNGTuber-Idle2","play"],
  ["PNGTuber-Loading","PNGTuber-Loading","play"],
  ["PNGTuber-Talk","PNGTuber-Talk","play"],
  ["PNGTuber-Talk2","PNGTuber-Talk2","play"],
  ["PNGTuber-Yap","PNGTuber-Yap","play"],
  ["PaidBreak-EasyMode","PaidBreak-EasyMode","slack"],
  ["PaidBreak-HardMode","PaidBreak-HardMode","slack"],
  ["Pat","Pat","shy"],
  ["Pat-2","Pat-2","shy"],
  ["Pillow-Lick","Pillow-Lick","shy"],
  ["Pillow-Rub","Pillow-Rub","shy"],
  ["Pillow-Rub2","Pillow-Rub2","shy"],
  ["Point","Point","speechless"],
  ["Poor-CoinPurse1","Poor-CoinPurse1","sad"],
  ["Poor-CoinPurse2","Poor-CoinPurse2","sad"],
  ["Poor-Wallet1","Poor-Wallet1","sad"],
  ["Poor-Wallet2","Poor-Wallet2","sad"],
  ["Popcat-Frame","Popcat-Frame","surprise"],
  ["Popcat-Smooth","Popcat-Smooth","surprise"],
  ["Pray-1","Pray-1","think"],
  ["Pray-2","Pray-2","think"],
  ["Pray-Bless1","Pray-Bless1","love"],
  ["Pray-Bless2","Pray-Bless2","love"],
  ["Pray-Cry1","Pray-Cry1","sad"],
  ["Pray-Cry2","Pray-Cry2","sad"],
  ["Press","Press","play"],
  ["Pumpkin","Pumpkin","play"],
  ["Punch-1","Punch-1","play"],
  ["Punch-Angry","Punch-Angry","angry"],
  ["Punch-Yandere","Punch-Yandere","angry"],
  ["Question","Question","speechless"],
  ["Raid-1","Raid-1","cheer"],
  ["Raid-2","Raid-2","cheer"],
  ["RedPacket-2","RedPacket-2","love"],
  ["Redpacket-1","Redpacket-1","love"],
  ["Reverse","Reverse","surprise"],
  ["Rose","Rose","love"],
  ["Rub-1","Rub-1","shy"],
  ["Rub-Mascot","Rub-Mascot","play"],
  ["Salute-Energetic","Salute-Energetic","greet"],
  ["Salute-Serious","Salute-Serious","greet"],
  ["Salute-Slow","Salute-Slow","greet"],
  ["Scared-1","Scared-1","scared"],
  ["Scared-2","Scared-2","scared"],
  ["Scared-Cross","Scared-Cross","scared"],
  ["Score-0Point","Score-0Point","sad"],
  ["Score-10Point","Score-10Point","happy"],
  ["Shy-1","Shy-1","shy"],
  ["Shy-2","Shy-2","shy"],
  ["Shy-3","Shy-3","shy"],
  ["Sick","Sick","sad"],
  ["Sick-bed","Sick-bed","sad"],
  ["Sing","Sing","play"],
  ["SixSeven","SixSeven","surprise"],
  ["SixSeven-Dum","SixSeven-Dum","surprise"],
  ["Sleep-Normal","Sleep-Normal","sleepy"],
  ["Sleep-Preparing-Stage1","Sleep-Preparing-Stage1","sleepy"],
  ["Sleep-Preparing-Stage2","Sleep-Preparing-Stage2","sleepy"],
  ["Sleep-UU","Sleep-UU","sleepy"],
  ["Slipper-1","Slipper-1","scared"],
  ["Slipper-2","Slipper-2","scared"],
  ["Sparkler-1","Sparkler-1","play"],
  ["Sparkling-1","Sparkling-1","happy"],
  ["Sparkling-2","Sparkling-2","happy"],
  ["Sparkling-3","Sparkling-3","happy"],
  ["Spray","Spray","speechless"],
  ["Stinky-1","Stinky-1","speechless"],
  ["Stinky-2","Stinky-2","speechless"],
  ["Stop","Stop","angry"],
  ["StopsWorking","StopsWorking","slack"],
  ["Sunglasses-Gleam","Sunglasses-Gleam","play"],
  ["Sunglasses-Loop","Sunglasses-Loop","play"],
  ["Sunglasses-PixelGleam","Sunglasses-PixelGleam","play"],
  ["Sunglasses-Remove","Sunglasses-Remove","play"],
  ["Surprise","Surprise","surprise"],
  ["Swatter","Swatter","angry"],
  ["Sweat","Sweat","speechless"],
  ["Sweat-Wipe1","Sweat-Wipe1","speechless"],
  ["Sweat-Wipe2","Sweat-Wipe2","speechless"],
  ["Tablet","Tablet","think"],
  ["TailWag","TailWag","happy"],
  ["TakeMyMoney","TakeMyMoney","sad"],
  ["Tape","Tape","speechless"],
  ["Tea-1","Tea-1","eat"],
  ["Tea-2","Tea-2","eat"],
  ["Tea-3","Tea-3","eat"],
  ["Think-Confident","Think-Confident","think"],
  ["Think-Serious","Think-Serious","think"],
  ["ThisIsFine-1","ThisIsFine-1","sad"],
  ["ThisIsFine-2","ThisIsFine-2","sad"],
  ["ThisIsFine-3","ThisIsFine-3","sad"],
  ["ThisIsFine-4","ThisIsFine-4","sad"],
  ["ThisIsFine-5","ThisIsFine-5","sad"],
  ["ThisIsFine-6","ThisIsFine-6","sad"],
  ["ThumbDown","ThumbDown","speechless"],
  ["ThumbUp","ThumbUp","happy"],
  ["TrashBin","TrashBin","sad"],
  ["TrashTuber-Idle","TrashTuber-Idle","play"],
  ["TrashTuber-Talk","TrashTuber-Talk","play"],
  ["TrashTuber-Yap","TrashTuber-Yap","play"],
  ["Trophy-1","Trophy-1","cheer"],
  ["Type-Angry","Type-Angry","angry"],
  ["Type-Annoyed","Type-Annoyed","angry"],
  ["Type-Normal","Type-Normal","work"],
  ["Wiggle-1","Wiggle-1","play"],
  ["Wiggle-2","Wiggle-2","play"],
  ["Wink","Wink","shy"],
  ["Work-Angry","Work-Angry","angry"],
  ["Work-Nap","Work-Nap","sleepy"],
  ["Work-Normal","Work-Normal","work"],
  ["Work-Tired","Work-Tired","sleepy"],
  ["Yay","Yay","happy"],
  ["dor","dor","love"],
];

// 聊天气泡、待机搭话和自动接话从这里挑；每个情绪一组。
const CURATED = {
  "happy": [
    "Laugh", "Yay", "ThumbUp", "Celebration", "Sparkling-1", "Sparkling-2", "Sparkling-3", "TailWag",
    "Score-10Point", "Clap-1", "Clap-2", "Clap-3", "NewYear-Banner"
  ],
  "tease": [
    "Laugh-Point"
  ],
  "shy": [
    "Blink-1", "Blushing-1", "Blushing-2", "Boop", "CheekSqueeze", "Pat", "Pat-2", "Shy-1",
    "Shy-2", "Shy-3", "Wink", "Book-Blush", "dor"
  ],
  "sad": [
    "Cry-1", "Cry-2", "Cry-3", "Hurt", "Sick", "Sick-bed", "NeedFood", "ThisIsFine-1",
    "ThisIsFine-2", "ThisIsFine-3", "Pray-Cry1", "Pray-Cry2", "Poor-CoinPurse1", "Poor-CoinPurse2", "Poor-Wallet1", "Poor-Wallet2"
  ],
  "angry": [
    "Angry", "Stop", "Type-Angry", "Work-Angry", "Fire-1", "Fire-2"
  ],
  "surprise": [
    "Dum-1", "Dum-2", "Dum-3", "Dum-Sticker-1", "Dum-Sticker-2", "Exclamation", "Popcat-Frame", "Popcat-Smooth",
    "Reverse", "SixSeven", "Surprise"
  ],
  "think": [
    "Book-Read", "Draw-Normal", "Idea", "Nerd-1", "Nerd-2", "Nerd-3", "Noted-1", "Noted-2",
    "Tablet", "Think-Confident", "Think-Serious", "Pray-1", "Pray-2"
  ],
  "sleepy": [
    "Battery-Low", "Dizzy", "Hypnosis", "Sleep-Normal", "Sleep-Preparing-Stage1", "Sleep-Preparing-Stage2", "Sleep-UU", "Work-Nap",
    "Work-Tired", "Cozy-CupIdle", "Cozy-MugIdle"
  ],
  "eat": [
    "Cake", "Drink-BeverageCup", "Drink-EnergyDrink1", "Drink-EnergyDrink2", "Eat-Donut", "Eat-Gingerbread", "Eat-Popcorn", "Eat-Watermelon",
    "Tea-1", "Tea-2", "Tea-3", "Hydrate", "Drooling-Chopstick", "Drooling-ForkKnife", "Cozy-Gingerbread", "Cozy-CupTalk",
    "Cozy-CupYap", "Cozy-MugTalk", "Cozy-MugYap", "Lick-IceCream", "Lick-Popsicle"
  ],
  "slack": [
    "Jail-1", "Jail-2", "Loading-Cup", "Loading-Mug", "PaidBreak-EasyMode", "PaidBreak-HardMode", "StopsWorking", "Cozy-CupIdle",
    "Cozy-MugIdle"
  ],
  "work": [
    "Type-Normal", "Work-Normal", "Clean", "Broom", "Draw-Normal", "Draw-Tired"
  ],
  "cheer": [
    "Cheer", "Cheers-Beer", "Cheers-Champagne", "Lightstick-1", "Lightstick-2", "Megaphone", "Raid-1", "Raid-2",
    "Trophy-1", "Clap-1", "Clap-2", "Clap-3", "Sparkler-1", "NewYear-Banner", "Salute-Energetic"
  ],
  "speechless": [
    "Copium", "Head-Shake", "Mute-1", "Mute-2", "Point", "Question", "Spray", "Sweat",
    "Sweat-Wipe1", "Sweat-Wipe2", "Tape", "ThumbDown", "Stinky-1", "Stinky-2"
  ],
  "love": [
    "Luv-1", "Luv-2", "Luv-3", "Rose", "LoveLetter", "Gift-1", "Gift-2", "Gift-3",
    "Gift-4", "Gift-5", "Redpacket-1", "RedPacket-2", "Pray-Bless1", "Pray-Bless2", "dor"
  ],
  "greet": [
    "Arrive", "Arrive-Chopstick", "Arrive-Spoon", "Bell", "Greeting-1", "Greeting-2", "Head-Nod", "Lurk-1",
    "Lurk-2", "Salute-Energetic", "Salute-Serious", "Salute-Slow"
  ],
  "play": [
    "Bite-1", "Bite-2", "Blep-1", "Blep-2", "Blep-3", "Blep-4", "Button", "Button-Punch",
    "Dance-1", "Dance-Caramelldansen", "Dance-Helltaker", "Dance-LowCortisol", "Dance-Scuba", "Game", "Guitar", "Music-1",
    "Music-2", "Music-3", "Sing", "Wiggle-1", "Wiggle-2", "Drive", "Magic", "Sunglasses-Gleam",
    "FoldingFans", "Sparkler-1", "Rub-Mascot", "Cozy-Mascot", "Lick"
  ],
  "scared": [
    "Nervous-1", "Nervous-2", "Nervous-3", "Scared-1", "Scared-2", "Scared-Cross", "Slipper-1", "Slipper-2"
  ],
};

const SUFFIX = /_\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/;

/** "ANIM_Arrive.webp" -> "Arrive" */
function shortName(file) {
  return String(file)
    .replace(/\.(gif|apng|png|webp)$/i, "")
    .replace(/^ANIM_/, "")
    .replace(/^蓝色大肥鱼_/, "")
    .replace(/\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/, "");
}

const BY_SHORT = new Map(TABLE.map(([name, label, mood]) => [name, { label, mood }]));

function describe(file) {
  const hit = BY_SHORT.get(shortName(file));
  if (!hit) return null;
  return { name: hit.label, mood: hit.mood, scene: MOODS[hit.mood].scene };
}

module.exports = { MOODS, TABLE, CURATED, shortName, describe };
