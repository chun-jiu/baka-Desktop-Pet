// Windows speech, through the SAPI engines that ship with the OS.
//
// The .NET speech classes are not reachable from Electron's Node, so both
// directions go through powershell.exe and the scripts in native/. Speech
// output was removed: the offline voice was too robotic to keep.
"use strict";

const { spawn } = require("node:child_process");

const POWERSHELL = "powershell.exe";

/** Run one of the native scripts and collect its output. */
function run(script, args) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(POWERSHELL, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...args], {
        windowsHide: true
      });
    } catch (err) {
      resolve({ code: -1, out: "", err: err.message });
      return;
    }
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", (e) => resolve({ code: -1, out, err: e.message }));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

/** Speech to text for one 16 kHz mono WAV file. */
async function transcribe(script, wavPath) {
  const { code, out, err } = await run(script, ["-WavePath", wavPath]);
  if (code !== 0 && !out.trim()) {
    return { text: "", error: (err || "").trim().slice(0, 300) || "识别失败" };
  }
  return { text: out.replace(/\r/g, "").trim(), error: "" };
}

/** OCR a screenshot. Returns the recognised text, line by line. */
async function readImage(script, imagePath) {
  const { out } = await run(script, ["-ImagePath", imagePath]);
  return normalizeOcr(out);
}

/**
 * The Windows engine separates every character with a space. Joining spaces
 * between two CJK characters without touching the ones between words keeps both
 * readable.
 */
function normalizeOcr(text) {
  return String(text || "")
    .replace(/[ \t]+/g, " ")
    .replace(/([\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, "$1")
    .replace(/([\u4e00-\u9fff]) (?=[，。！？、：；）】」』])/g, "$1")
    .replace(/([，。！？、：；（【「『]) (?=[\u4e00-\u9fff])/g, "$1")
    .replace(/ +\n/g, "\n")
    .trim();
}

module.exports = { transcribe, readImage, normalizeOcr };
