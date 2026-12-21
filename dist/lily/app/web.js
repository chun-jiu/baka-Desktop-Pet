// Web access for the conversation: a search tool and a page fetcher.
//
// Search goes to Bing's HTML page, which is the one engine that answers a plain
// GET from this network without a key. The model decides when to use either
// tool; nothing here is called unless it asks.
"use strict";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const SEARCH_URL = "https://cn.bing.com/search";
const PAGE_LIMIT = 4000;

const TOOLS = [
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the web. Use it for news, prices, releases, facts you are unsure about, or anything that may have changed recently.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search keywords" }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description: "Fetch one web page and return its readable text. Use it after a search when a snippet is not enough.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Absolute http(s) URL" }
        },
        required: ["url"]
      }
    }
  }
];

function decodeCodePoint(num) {
  return Number.isInteger(num) && num >= 0 && num <= 0x10ffff ? String.fromCodePoint(num) : "";
}

function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => decodeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, code) => decodeCodePoint(Number(code)))
    .replace(/&ensp;|&emsp;/g, " ");
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function decodeBingLink(href) {
  try {
    const url = new URL(href, SEARCH_URL);
    const raw = url.searchParams.get("u");
    if (raw && raw.startsWith("a1")) {
      const padded = raw.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      const decoded = Buffer.from(padded, "base64").toString("utf8");
      if (/^https?:\/\//.test(decoded)) return decoded;
    }
    return url.href;
  } catch (_) {
    return href;
  }
}

/** Pull the ordinary result list out of Bing's HTML. */
function parseResults(html, limit) {
  const blocks = String(html).split('<li class="b_algo"').slice(1);
  const results = [];
  for (const block of blocks) {
    const link = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const snippet = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const title = stripTags(link[2]);
    const url = decodeBingLink(link[1]);
    if (!title || !/^https?:/i.test(url)) continue;
    results.push({ title, url, snippet: snippet ? stripTags(snippet[1]) : "" });
    if (results.length >= limit) break;
  }
  return results;
}

async function searchWeb(query, { signal, limit = 6 } = {}) {
  const q = String(query || "").trim();
  if (!q) throw new Error("搜索词是空的");
  const res = await fetch(`${SEARCH_URL}?q=${encodeURIComponent(q)}&setlang=zh-Hans`, {
    headers: {
      "User-Agent": UA,
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
      Accept: "text/html"
    },
    signal
  });
  if (!res.ok) throw new Error(`搜索失败（HTTP ${res.status}）`);
  const results = parseResults(await res.text(), limit);
  if (results.length === 0) throw new Error("没有搜到结果");
  return results;
}

/** Readable text of a page, with scripts, styles and markup dropped. */
function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

const MAX_HTML_BYTES = 1024 * 1024;

async function readBodyLimited(res, limitBytes = MAX_HTML_BYTES) {
  if (!res.body || typeof res.body.getReader !== "function") {
    return (await res.text()).slice(0, limitBytes);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > limitBytes) {
        chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - limitBytes))));
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchPage(url, { signal, maxChars = PAGE_LIMIT } = {}) {
  const target = String(url || "").trim();
  if (!/^https?:\/\//i.test(target)) throw new Error("只支持 http(s) 地址");
  const res = await fetch(target, {
    headers: { "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9" },
    signal,
    redirect: "follow"
  });
  if (!res.ok) throw new Error(`打开页面失败（HTTP ${res.status}）`);
  const type = String(res.headers.get("content-type") || "");
  if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
    throw new Error("这个链接不是网页");
  }
  const text = htmlToText(await readBodyLimited(res));
  return { url: res.url, text: text.slice(0, maxChars) };
}

/** Run one tool call and return the text the model should read. */
async function runTool(name, args, { signal } = {}) {
  if (name === "web_search") {
    const results = await searchWeb(args && args.query, { signal });
    return results
      .map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${r.snippet}`)
      .join("\n\n");
  }
  if (name === "fetch_url") {
    const page = await fetchPage(args && args.url, { signal });
    return `${page.url}\n\n${page.text}`;
  }
  throw new Error(`未知工具：${name}`);
}

module.exports = { TOOLS, searchWeb, fetchPage, htmlToText, parseResults, runTool };
