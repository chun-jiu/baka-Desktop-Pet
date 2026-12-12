// Where the user is.
//
// Two sources: the Windows location service (Wi-Fi and GPS, if the user turned it
// on) and, when that is off or unavailable, the public IP address. IP location is
// city-level at best, which is all the pet needs and all it is given.
"use strict";

const { spawn } = require("node:child_process");

const TOOL = {
  type: "function",
  function: {
    name: "get_location",
    description:
      "Find out roughly where the user is (city and coordinates). Use it for weather, local time, local services or anything that depends on where they are.",
    parameters: { type: "object", properties: {}, required: [] }
  }
};

const POWERSHELL = "powershell.exe";

// Set once the OS says it will not give us a position, so later calls skip the
// several seconds that script spends starting up and being refused.
let windowsUnavailable = false;

function windowsLocation(scriptPath, accuracy = "default") {
  if (windowsUnavailable) return Promise.resolve(null);
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath];
  if (accuracy === "high") args.push("-Accuracy", "high");
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(POWERSHELL, args, { windowsHide: true });
    } catch (_) {
      resolve(null);
      return;
    }
    let out = "";
    // A GPS fix takes longer to arrive than a Wi-Fi one.
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch (_) {
        // Already gone.
      }
    }, accuracy === "high" ? 4500 : 2500);
    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 2) windowsUnavailable = true;
      const lat = /lat=(-?[\d.]+)/.exec(out);
      const lon = /lon=(-?[\d.]+)/.exec(out);
      const acc = /acc=(\d+)/.exec(out);
      if (!lat || !lon) {
        resolve(null);
        return;
      }
      resolve({
        lat: Number(lat[1]),
        lon: Number(lon[1]),
        accuracy: acc ? Number(acc[1]) : null,
        source: accuracy === "high" ? "windows-gps" : "windows"
      });
    });
  });
}

/**
 * Two lookups at once: one knows the coordinates, the other speaks Chinese.
 * Whichever answers first is not enough on its own, so both are awaited.
 */
async function ipLocation(signal) {
  const [coords, chinese] = await Promise.all([
    (async () => {
      try {
        const res = await fetch("https://ipwho.is/", { signal });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || data.success === false) return null;
        return {
          country: data.country || "",
          region: data.region || "",
          city: data.city || "",
          lat: typeof data.latitude === "number" ? data.latitude : null,
          lon: typeof data.longitude === "number" ? data.longitude : null
        };
      } catch (_) {
        return null;
      }
    })(),
    (async () => {
      try {
        const res = await fetch("https://myip.ipip.net", { signal });
        const text = await res.text();
        const match = /来自于[:：]\s*(.+)/.exec(text);
        if (!match) return null;
        const parts = match[1].trim().split(/\s+/);
        return { country: parts[0] || "", region: parts[1] || "", city: parts[2] || "" };
      } catch (_) {
        return null;
      }
    })()
  ]);

  const base = coords || chinese;
  if (!base) return null;
  return {
    // Chinese names when the Chinese service answered, coordinates from the other.
    country: (chinese && chinese.country) || base.country || "",
    region: (chinese && chinese.region) || base.region || "",
    city: (chinese && chinese.city) || base.city || "",
    lat: coords ? coords.lat : null,
    lon: coords ? coords.lon : null,
    source: "ip"
  };
}

/** Coordinates when the OS allows it, a city in every other case. */
// A position does not move in ten minutes, and the IP lookups take a few seconds.
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

/**
 * Where the user is.
 *
 * "system" asks the Windows location service, then GPS, then the public IP;
 * "ip" skips straight to the IP address.
 */
async function locate(scriptPath, { signal, source = "system" } = {}) {
  const key = source === "ip" ? "ip" : "system";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.place;

  let place = null;
  if (key === "ip") {
    place = await ipLocation(signal);
  } else {
    // System location first; if it cannot produce a fix (service off, no
    // Wi-Fi), ask for a GNSS/GPS fix before settling for the IP address.
    const precise = (await windowsLocation(scriptPath, "default")) || (await windowsLocation(scriptPath, "high"));
    if (precise) {
      // A city label makes the coordinates usable in conversation; failing to
      // get one leaves the coordinates alone.
      const coarse = await ipLocation(signal).catch(() => null);
      place = {
        ...precise,
        city: coarse ? coarse.city : "",
        region: coarse ? coarse.region : "",
        country: coarse ? coarse.country : "",
        source: precise.source
      };
    } else {
      // Neither the system service nor GPS answered: the IP is the last resort.
      place = await ipLocation(signal);
    }
  }

  cache.set(key, { at: Date.now(), place });
  return place;
}

/** What the model reads. */
function describe(place) {
  if (!place) return "定位不到：系统的位置服务没开，或者没有网络。";
  const parts = [place.country, place.region, place.city].filter(Boolean);
  const where = parts.join(" ") || "未知位置";
  const coords =
    typeof place.lat === "number" && typeof place.lon === "number"
      ? "，纬度 " + place.lat.toFixed(2) + "，经度 " + place.lon.toFixed(2)
      : "";
  const precision =
    place.source === "windows-gps"
      ? "系统定位（GPS）"
      : place.source === "windows"
        ? "系统定位"
        : "IP 定位，只能精确到城市，可能有几十公里误差";
  return "用户当前大致在：" + where + "（" + precision + coords + "）。";
}

async function runTool(scriptPath, { signal, source } = {}) {
  return describe(await locate(scriptPath, { signal, source }));
}

module.exports = { TOOL, locate, describe, runTool };