// Microphone plumbing shared by the pet window (always-on) and the ask box
// (hold to talk).
//
// Captured in the page as raw samples and wrapped in a WAV header here, because
// the recogniser in main reads a file and nothing on this machine transcodes one
// for us.
"use strict";

(function () {
  const RATE = 16000;

  function merge(chunks) {
    let total = 0;
    for (const chunk of chunks) total += chunk.length;
    const out = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  function downsample(samples, from, to) {
    if (to >= from) return samples;
    const ratio = from / to;
    const length = Math.floor(samples.length / ratio);
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += samples[j];
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }

  function encodeWav(samples, rate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const ascii = (offset, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    ascii(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (const sample of samples) {
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
    return buffer;
  }

  /** One 16 kHz mono WAV from captured samples. */
  function toWav(samples, rate) {
    return new Uint8Array(encodeWav(downsample(samples, rate, RATE), RATE));
  }

  function level(samples) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / samples.length);
  }

  /**
   * Open the microphone and hand every buffer to onChunk.
   * Returns a handle whose stop() resolves with everything captured.
   */
  async function startCapture(onChunk, options) {
    const keep = !options || options.keep !== false;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    const ctx = new AudioContext();
    await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      // Always-on sessions run for hours: only the caller's own buffer is kept.
      if (keep) chunks.push(new Float32Array(input));
      if (onChunk) onChunk(input, event.inputBuffer.sampleRate);
    };
    source.connect(processor);
    processor.connect(ctx.destination);

    return {
      sampleRate: ctx.sampleRate,
      async stop() {
        processor.disconnect();
        source.disconnect();
        for (const track of stream.getTracks()) track.stop();
        const rate = ctx.sampleRate;
        await ctx.close().catch(() => {});
        return { samples: merge(chunks), rate };
      }
    };
  }

  window.PetVoice = { RATE, startCapture, toWav, level };
})();
