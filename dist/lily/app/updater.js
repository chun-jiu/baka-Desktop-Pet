// 检查更新：清单在仓库里，按文件哈希做增量下载。
// 莉莉白分支用 dist/lily/ 自己的更新清单；千万别改回 dist/manifest.json，那是琪露诺分支的。
//
// 程序以解包目录 resources/app 运行（没有 app.asar 锁），所以可以直接替换
// 单个文件；人设卡在 userData，清单里永远不会出现，换角色不受影响。
"use strict";

const { app, net, session } = require("electron");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const RAW_GITHUB =
  "https://raw.githubusercontent.com/chun-jiu/baka-Desktop-Pet/main/dist/lily/manifest.json";
const MANIFEST_URLS = [
  // 国内直连，优先；Gitee 有强制同步按钮，发版后同步一下。
  "https://gitee.com/chun--jiu/baka-Desktop-Pet/raw/main/dist/lily/manifest.json",
  "https://gh-proxy.com/" + RAW_GITHUB,
  RAW_GITHUB
];
const MANIFEST_URL = RAW_GITHUB;

const proxySessions = new Map();

/** Optional proxy so updates work on networks that cannot reach GitHub directly. */
async function sessionFor(proxy) {
  if (!proxy) return null;
  if (!proxySessions.has(proxy)) {
    const sess = session.fromPartition("baka-update-" + proxySessions.size);
    await sess.setProxy({ proxyRules: String(proxy) }).catch(() => {});
    proxySessions.set(proxy, sess);
  }
  return proxySessions.get(proxy);
}

async function request(url, { timeoutMs = 30000, proxy = "" } = {}) {
  const sess = await sessionFor(proxy);
  return new Promise((resolve, reject) => {
    const req = net.request({ url, session: sess });
    const chunks = [];
    const timer = setTimeout(() => {
      try { req.abort(); } catch (_) {}
      reject(new Error("请求超时"));
    }, timeoutMs);
    req.on("response", (res) => {
      if (res.statusCode >= 400) {
        res.resume();
        clearTimeout(timer);
        reject(new Error("HTTP " + res.statusCode));
        return;
      }
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
    });
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.end();
  });
}

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  hash.update(await fsp.readFile(file));
  return hash.digest("hex");
}

// 人设卡是 .md，永远不覆盖；persona.js 是程序模块，必须能更新。
function isPersona(rel) {
  return /(^|[\\/])persona[-_.][^\\/]*\.md$/i.test(rel);
}

function compareVersions(a, b) {
  const left = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const right = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function resolveWithin(root, rel) {
  const base = path.resolve(root);
  const target = path.resolve(base, rel);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error("更新路径越界：" + rel);
  }
  return target;
}

/** app/... 在 resources/app 下；native/... 在 resources 下；其余在 exe 旁边。 */
function localPath(rel) {
  const clean = String(rel).replace(/\\/g, "/");
  if (clean.startsWith("app/")) return resolveWithin(path.join(process.resourcesPath, "app"), clean.slice(4));
  if (clean === "app.asar" || clean.startsWith("native/")) return resolveWithin(process.resourcesPath, clean);
  return resolveWithin(path.dirname(process.execPath), clean);
}

/**
 * 读清单并和本地文件比对；只有哈希不同（或本地缺失）的文件才进 plan。
 */
async function fetchManifest(manifestUrl, proxy = "") {
  const url = manifestUrl || MANIFEST_URL;
  // raw.githubusercontent.com caches for a few minutes; a timestamp keeps
  // "check update" honest right after a release.
  const fresh = url + (url.includes("?") ? "&" : "?") + "t=" + Date.now();
  const raw = await request(fresh, { proxy, timeoutMs: 8000 });
  let manifest;
  try {
    manifest = JSON.parse(raw.toString("utf8"));
  } catch (_) {
    throw new Error("清单格式不对");
  }

  // 清单不写死 base：从哪个镜像取到，就相对哪个镜像下载，Gitee/GitHub 都能用。
  const base = new URL(".", url).href;
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const plan = [];
  let totalBytes = 0;

  for (const item of files) {
    if (!item || !item.path || !item.sha256) continue;
    if (isPersona(item.path)) continue; // 人设永远不覆盖
    const dest = localPath(item.path);
    let current = "";
    try {
      current = await sha256(dest);
    } catch (_) {
      current = "";
    }
    if (current === item.sha256) continue;
    const fileUrl = /^https?:\/\//i.test(item.url || "") ? item.url : base + String(item.url || item.path);
    plan.push({ path: item.path, url: fileUrl, sha256: item.sha256, size: Number(item.size) || 0 });
    totalBytes += Number(item.size) || 0;
  }

  return {
    current: app.getVersion(),
    latest: String(manifest.version || "0"),
    newer: compareVersions(manifest.version, app.getVersion()) > 0,
    notes: String(manifest.notes || ""),
    url: String(manifest.page || "https://github.com/chun-jiu/baka-Desktop-Pet"),
    plan,
    totalBytes,
    manifestUrl: url,
    proxyUsed: proxy
  };
}

/**
 * Try the configured proxy first, then direct, then the usual local proxy
 * ports. That way a running Clash/Veee is enough — no system-wide VPN needed.
 */
async function check(manifestUrl, proxy = "") {
  const urls = manifestUrl ? [manifestUrl] : MANIFEST_URLS;
  const candidates = [];
  if (proxy) candidates.push(proxy);
  candidates.push("", "http://127.0.0.1:7897");
  const uniqueCandidates = [...new Set(candidates)];
  let lastError = null;
  const results = await Promise.all(
    urls.map(async (url) => {
      for (const candidate of uniqueCandidates) {
        try {
          return await fetchManifest(url, candidate);
        } catch (err) {
          lastError = err;
        }
      }
      return null;
    })
  );
  const found = results.filter(Boolean);
  if (!found.length) throw lastError || new Error("连不上更新服务器");
  // 各镜像可能缓存不同版本：取最新的那份，避免 Gitee 同步慢时漏更新。
  found.sort((a, b) => compareVersions(b.latest, a.latest));
  return found[0];
}

/** 下载并逐个替换。返回是否有文件被改动。 */
async function apply(plan, proxy = "") {
  let changed = 0;
  for (const item of plan) {
    const bytes = await request(item.url, { timeoutMs: 120000, proxy });
    const hash = crypto.createHash("sha256").update(bytes).digest("hex");
    if (hash !== item.sha256) throw new Error("校验失败：" + item.path);
    const dest = localPath(item.path);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, bytes);
    changed += 1;
  }
  return { changed };
}

module.exports = { MANIFEST_URL, check, apply, compareVersions };
