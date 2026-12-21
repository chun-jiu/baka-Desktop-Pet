// Screen capture for the "look at my screen" action.
//
// The image is only ever made when the user asks and is deleted right after
// OCR; nothing is uploaded anywhere — the text the recogniser produces is what
// the model sees.
"use strict";

const { desktopCapturer, screen } = require("electron");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const MAX_WIDTH = 1920;

async function grab() {
  const display = screen.getPrimaryDisplay();
  const scale = display.scaleFactor || 1;
  const width = Math.min(MAX_WIDTH, Math.round(display.size.width * scale));
  const height = Math.max(1, Math.round((width * display.size.height) / display.size.width));

  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width, height }
  });
  const source = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error("拿不到屏幕画面");

  // JPEG for the vision model: a 4K PNG is several megabytes of base64 for no
  // extra detail the model can use. Only write a PNG temp file if OCR fallback runs.
  const thumb = source.thumbnail;
  let tempFile = "";
  return {
    jpeg: thumb.toJPEG(80),
    async ensurePngFile() {
      if (!tempFile) {
        tempFile = path.join(os.tmpdir(), `wgp-screen-${process.pid}-${Date.now()}.png`);
        await fsp.writeFile(tempFile, thumb.toPNG());
      }
      return tempFile;
    },
    async cleanup() {
      if (tempFile) await discard(tempFile);
    }
  };
}

async function discard(file) {
  if (!file) return;
  await fsp.unlink(file).catch(() => {});
}

module.exports = { grab, discard };