// Reminders, alarms and the daily journal.
//
// Everything is local JSON next to config.json: a list of one-shot reminders
// (with the moment they are due) and a day-keyed journal written by the model.
"use strict";

const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

let itemsFile = "";
let journalFile = "";
let items = [];
let journal = [];
let itemsSaveChain = Promise.resolve();
let journalSaveChain = Promise.resolve();

function normalizeLocalTime(at) {
  if (typeof at === "string") {
    const s = at.trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) return s.replace(" ", "T");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + "T09:00:00";
  }
  return at;
}

async function load(dir) {
  itemsFile = path.join(dir, "schedules.json");
  journalFile = path.join(dir, "journal.json");
  try {
    const saved = JSON.parse(await fsp.readFile(itemsFile, "utf8"));
    items = Array.isArray(saved) ? saved.filter((item) => item && item.at && typeof item.text === "string") : [];
  } catch (_) {
    items = [];
  }
  try {
    const saved = JSON.parse(await fsp.readFile(journalFile, "utf8"));
    journal = Array.isArray(saved) ? saved.filter((entry) => entry && entry.day && typeof entry.text === "string") : [];
  } catch (_) {
    journal = [];
  }
}

async function saveItems() {
  const snapshot = JSON.stringify(items, null, 2);
  itemsSaveChain = itemsSaveChain.then(() => fsp.writeFile(itemsFile, snapshot, "utf8")).catch(() => {});
  return itemsSaveChain;
}

async function saveJournal() {
  const snapshot = JSON.stringify(journal, null, 2);
  journalSaveChain = journalSaveChain.then(() => fsp.writeFile(journalFile, snapshot, "utf8")).catch(() => {});
  return journalSaveChain;
}

function all() {
  return items.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function upcoming(now = Date.now()) {
  return all().filter((item) => !item.fired && new Date(item.at).getTime() > now);
}

function past() {
  return all().filter((item) => item.fired || new Date(item.at).getTime() <= Date.now()).slice(-30).reverse();
}

async function add({ text, at, kind }) {
  const when = new Date(normalizeLocalTime(at));
  if (Number.isNaN(when.getTime())) throw new Error("时间格式不对");
  const item = {
    id: randomUUID().slice(0, 8),
    text: String(text || "").trim().slice(0, 120),
    at: when.toISOString(),
    kind: kind === "alarm" ? "alarm" : "schedule",
    fired: false
  };
  if (!item.text) throw new Error("提醒内容不能为空");
  items.push(item);
  await saveItems();
  return item;
}

async function remove(id) {
  const before = items.length;
  items = items.filter((item) => item.id !== id);
  if (items.length !== before) await saveItems();
  return before !== items.length;
}

async function due(now = Date.now()) {
  return all().filter((item) => !item.fired && new Date(item.at).getTime() <= now);
}

async function markFired(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item || item.fired) return;
  item.fired = true;
  await saveItems();
}

function journalAll() {
  return journal.slice().sort((a, b) => String(b.day).localeCompare(String(a.day)));
}

async function addJournal(day, text) {
  const existing = journal.find((entry) => entry.day === day);
  if (existing) existing.text = text;
  else journal.push({ day, text });
  await saveJournal();
}

module.exports = { load, all, upcoming, past, add, remove, due, markFired, journalAll, addJournal };
