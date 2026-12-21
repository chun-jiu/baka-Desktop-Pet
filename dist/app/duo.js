// Local pairing between two running pet instances (one per character).
// Each instance publishes a loopback HTTP endpoint + short-lived presence file;
// the other can pick up the thread automatically or answer an auto-discussion turn.
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const PRESENCE_TTL_MS = 9000;
const SESSION_TTL_MS = 15000;
const POLL_MS = 1200;
const HEARTBEAT_MS = 2000;
const MAX_BODY = 256 * 1024;

function readJsonSync(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { return null; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

class DuoService {
  constructor(options) {
    const opts = options || {};
    this.id = String(opts.id || "unknown");
    this.name = String(opts.name || this.id);
    this.presenceDir = String(opts.presenceDir || "");
    this.presencePath = path.join(this.presenceDir, "presence-" + this.id + ".json");
    this.conversationPath = path.join(this.presenceDir, "conversation.json");
    this.token = crypto.randomBytes(16).toString("hex");
    this.server = null;
    this.port = 0;
    this.peer = null;
    this.conversation = null;
    this.hostConversation = false;
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.lastStatusKey = "";
    this.onPeerChat = typeof opts.onPeerChat === "function" ? opts.onPeerChat : null;
    this.onPeerTurn = typeof opts.onPeerTurn === "function" ? opts.onPeerTurn : null;
    this.onPeerStop = typeof opts.onPeerStop === "function" ? opts.onPeerStop : null;
    this.onChange = typeof opts.onChange === "function" ? opts.onChange : null;
  }

  async start() {
    if (this.server) return;
    await fsp.mkdir(this.presenceDir, { recursive: true });
    this.server = http.createServer((req, res) => {
      this.handle(req, res).catch((err) => {
        this.respond(res, 500, { ok: false, error: (err && err.message) || "服务暂时出错" });
      });
    });
    await new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      this.server.once("error", onError);
      this.server.listen(0, "127.0.0.1", () => {
        this.server.removeListener("error", onError);
        this.port = this.server.address().port;
        resolve();
      });
    });
    await this.writePresence();
    this.heartbeatTimer = setInterval(() => {
      this.writePresence().catch(() => {});
      this.refreshConversation();
    }, HEARTBEAT_MS);
    this.pollTimer = setInterval(() => { this.poll().catch(() => {}); }, POLL_MS);
    await this.poll();
  }

  async stop() {
    clearInterval(this.pollTimer);
    clearInterval(this.heartbeatTimer);
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.endConversation();
    try { fs.unlinkSync(this.presencePath); } catch (_) {}
    if (this.server) {
      await new Promise((resolve) => {
        try { this.server.close(() => resolve()); } catch (_) { resolve(); }
      });
      this.server = null;
    }
  }

  async writePresence() {
    await fsp.mkdir(this.presenceDir, { recursive: true });
    const data = {
      id: this.id,
      name: this.name,
      port: this.port,
      token: this.token,
      pid: process.pid,
      updatedAt: Date.now()
    };
    const temp = this.presencePath + ".tmp";
    await fsp.writeFile(temp, JSON.stringify(data), "utf8");
    await fsp.rename(temp, this.presencePath).catch(async () => {
      await fsp.writeFile(this.presencePath, JSON.stringify(data), "utf8");
    });
  }

  refreshConversation() {
    if (!this.hostConversation) return;
    const current = readJsonSync(this.conversationPath);
    if (current && current.hostId === this.id) {
      current.updatedAt = Date.now();
      writeJson(this.conversationPath, current);
    }
  }

  async poll() {
    let peer = null;
    let entries = [];
    try { entries = await fsp.readdir(this.presenceDir); } catch (_) {}
    for (const name of entries) {
      if (!name.startsWith("presence-") || !name.endsWith(".json")) continue;
      const file = path.join(this.presenceDir, name);
      if (file === this.presencePath) continue;
      const item = readJsonSync(file);
      if (!item || item.id === this.id || !item.port || !item.token) continue;
      if (Date.now() - Number(item.updatedAt || 0) > PRESENCE_TTL_MS) continue;
      if (!peer || Number(item.updatedAt) > Number(peer.updatedAt)) peer = item;
    }
    this.peer = peer;
    const lock = readJsonSync(this.conversationPath);
    if (!lock || !lock.hostId || Date.now() - Number(lock.updatedAt || 0) > SESSION_TTL_MS) {
      this.conversation = null;
      if (this.hostConversation && (!lock || lock.hostId !== this.id)) this.hostConversation = false;
    } else {
      this.conversation = { hostId: lock.hostId, hostName: lock.hostName || lock.hostId };
    }
    const key = JSON.stringify({
      peer: this.peer ? { id: this.peer.id, name: this.peer.name } : null,
      conversation: this.conversation ? this.conversation.hostId : null
    });
    if (key !== this.lastStatusKey) {
      this.lastStatusKey = key;
      this.emitChange();
    }
  }

  emitChange() {
    if (!this.onChange) return;
    try { this.onChange(this.status()); } catch (_) {}
  }

  status() {
    return {
      self: { id: this.id, name: this.name },
      peer: this.peer ? { id: this.peer.id, name: this.peer.name } : null,
      connected: Boolean(this.peer),
      conversation: this.conversation
        ? { hostId: this.conversation.hostId, hostName: this.conversation.hostName }
        : null
    };
  }

  beginConversation() {
    if (this.hostConversation) return true;
    const make = () => ({
      hostId: this.id,
      hostName: this.name,
      startedAt: Date.now(),
      updatedAt: Date.now()
    });
    try {
      const fd = fs.openSync(this.conversationPath, "wx");
      fs.writeFileSync(fd, JSON.stringify(make()));
      fs.closeSync(fd);
      this.hostConversation = true;
      this.conversation = { hostId: this.id, hostName: this.name };
      this.poll().catch(() => {});
      return true;
    } catch (err) {
      if (!err || err.code !== "EEXIST") return false;
      const current = readJsonSync(this.conversationPath);
      if (current && current.hostId !== this.id && Date.now() - Number(current.updatedAt || 0) <= SESSION_TTL_MS) {
        return false;
      }
      try { fs.unlinkSync(this.conversationPath); } catch (_) {}
      try {
        const fd = fs.openSync(this.conversationPath, "wx");
        fs.writeFileSync(fd, JSON.stringify(make()));
        fs.closeSync(fd);
        this.hostConversation = true;
        this.conversation = { hostId: this.id, hostName: this.name };
        this.poll().catch(() => {});
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  endConversation() {
    if (!this.hostConversation) return;
    const current = readJsonSync(this.conversationPath);
    if (!current || current.hostId === this.id) {
      try { fs.unlinkSync(this.conversationPath); } catch (_) {}
    }
    this.hostConversation = false;
    this.conversation = null;
    this.poll().catch(() => {});
  }

  async handle(req, res) {
    const remote = String((req.socket && req.socket.remoteAddress) || "");
    if (!(remote === "127.0.0.1" || remote === "::ffff:127.0.0.1" || remote === "::1")) {
      this.respond(res, 403, { ok: false, error: "仅本机可访问" });
      return;
    }
    if (String(req.headers["x-duo-token"] || "") !== this.token) {
      this.respond(res, 401, { ok: false, error: "配对令牌不对" });
      return;
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/duo/hello") {
      this.respond(res, 200, { ok: true, id: this.id, name: this.name });
      return;
    }
    if (req.method !== "POST") {
      this.respond(res, 404, { ok: false, error: "没有这个接口" });
      return;
    }
    const body = await this.readBody(req);
    if (url.pathname === "/duo/chat") {
      if (!this.onPeerChat) { this.respond(res, 503, { ok: false, error: "暂不可用" }); return; }
      const result = await Promise.resolve(this.onPeerChat(body || {}));
      this.respond(res, 200, result || { ok: true });
      return;
    }
    if (url.pathname === "/duo/turn") {
      if (!this.onPeerTurn) { this.respond(res, 503, { ok: false, error: "暂不可用" }); return; }
      const result = await Promise.resolve(this.onPeerTurn(body || {}, req, res));
      if (!res.writableEnded) this.respond(res, 200, result || { ok: false, error: "没有回答" });
      return;
    }
    if (url.pathname === "/duo/stop") {
      if (this.onPeerStop) { try { this.onPeerStop(body || {}); } catch (_) {} }
      this.respond(res, 200, { ok: true });
      return;
    }
    this.respond(res, 404, { ok: false, error: "没有这个接口" });
  }

  readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY) { reject(new Error("消息太长")); req.destroy(); return; }
        chunks.push(chunk);
      });
      req.on("end", () => {
        try {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve(text ? JSON.parse(text) : {});
        } catch (_) {
          reject(new Error("消息格式不对"));
        }
      });
      req.on("error", reject);
    });
  }

  respond(res, status, value) {
    if (res.writableEnded) return;
    try {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(value));
    } catch (_) {}
  }

  request(route, body, { signal, timeoutMs = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!this.peer) { reject(new Error("对方不在线")); return; }
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), "utf8");
      const headers = { "x-duo-token": this.peer.token };
      if (payload) {
        headers["content-type"] = "application/json";
        headers["content-length"] = payload.length;
      }
      let req;
      try {
        req = http.request({
          host: "127.0.0.1",
          port: this.peer.port,
          path: route,
          method: payload ? "POST" : "GET",
          headers
        }, (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (_) {}
            if (res.statusCode >= 400) {
              reject(new Error(parsed.error || ("对方返回 " + res.statusCode)));
              return;
            }
            resolve(parsed);
          });
        });
      } catch (err) {
        reject(err);
        return;
      }
      req.setTimeout(timeoutMs, () => { req.destroy(new Error("对方太久没有回应")); });
      req.on("error", reject);
      if (signal) {
        if (signal.aborted) { req.destroy(new Error("已中断")); return; }
        const onAbort = () => req.destroy(new Error("已中断"));
        signal.addEventListener("abort", onAbort, { once: true });
        req.on("close", () => signal.removeEventListener("abort", onAbort));
      }
      if (payload) req.write(payload);
      req.end();
    });
  }

  async sendPeerChat(message, extra, options) {
    if (!this.peer) return { ok: false, error: "对方不在线" };
    const extras = extra && typeof extra === "object" ? extra : {};
    const opts = options || {};
    try {
      const res = await this.request("/duo/chat", {
        ...extras,
        message: String(message || ""),
        fromId: this.id,
        fromName: this.name
      }, { timeoutMs: Number(opts.timeoutMs) || 120000, signal: opts.signal });
      return res || { ok: true };
    } catch (err) {
      return { ok: false, error: (err && err.message) || "消息没送到" };
    }
  }

  async requestPeerTurn(payload, { signal, timeoutMs = 120000 } = {}) {
    const res = await this.request("/duo/turn", payload, { signal, timeoutMs });
    return res;
  }

  async sendPeerStop() {
    if (!this.peer) return;
    try { await this.request("/duo/stop", {}, { timeoutMs: 5000 }); } catch (_) {}
  }
}

module.exports = { DuoService, PRESENCE_TTL_MS, SESSION_TTL_MS };
