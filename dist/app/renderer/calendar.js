// Calendar window: a month grid with reminders and journal days, plus the
// selected day's details.
"use strict";

const monthEl = document.getElementById("month");
const weekEl = document.getElementById("week");
const gridEl = document.getElementById("grid");
const dayTitleEl = document.getElementById("day-title");
const dayListEl = document.getElementById("day-list");

const WEEK = ["一", "二", "三", "四", "五", "六", "日"];
let data = { schedules: [], journal: [] };
let view = new Date();
let selected = new Date();
// Wording in her voice comes from the persona card (see ui:copy in main).
let copy = {};

function keyOf(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

function byDay() {
  const map = new Map();
  const entry = (day) => {
    if (!map.has(day)) map.set(day, { schedules: [], journal: null });
    return map.get(day);
  };
  for (const item of data.schedules) {
    const date = new Date(item.at);
    if (Number.isNaN(date.getTime())) continue;
    entry(keyOf(date)).schedules.push(item);
  }
  for (const item of data.journal) {
    entry(item.day).journal = item.text;
  }
  return map;
}

function renderWeek() {
  weekEl.textContent = "";
  for (const name of WEEK) {
    const cell = document.createElement("div");
    cell.textContent = name;
    weekEl.append(cell);
  }
}

function renderGrid() {
  const days = byDay();
  const today = keyOf(new Date());
  const selectedKey = keyOf(selected);
  const year = view.getFullYear();
  const month = view.getMonth();
  monthEl.textContent = year + " 年 " + (month + 1) + " 月";

  gridEl.textContent = "";
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const total = new Date(year, month + 1, 0).getDate();

  for (let i = 0; i < offset; i++) {
    const blank = document.createElement("div");
    blank.className = "cell blank";
    gridEl.append(blank);
  }

  for (let d = 1; d <= total; d++) {
    const date = new Date(year, month, d);
    const key = keyOf(date);
    const cell = document.createElement("div");
    cell.className = "cell";
    if (date.getDay() === 0) cell.classList.add("sunday");
    if (key === today) cell.classList.add("today");
    if (key === selectedKey) cell.classList.add("selected");
    if (days.has(key) && days.get(key).schedules.length) cell.classList.add("has-reminder");
    if (days.has(key) && days.get(key).journal) cell.classList.add("has-journal");

    const num = document.createElement("span");
    num.className = "num";
    num.textContent = String(d);
    cell.append(num);
    cell.addEventListener("click", () => {
      selected = date;
      renderGrid();
      renderDay();
    });
    gridEl.append(cell);
  }
}

function renderDay() {
  const key = keyOf(selected);
  const days = byDay();
  const entry = days.get(key) || { schedules: [], journal: null };
  dayTitleEl.textContent = selected.getMonth() + 1 + " 月 " + selected.getDate() + " 日";

  dayListEl.textContent = "";
  for (const item of entry.schedules) {
    const row = document.createElement("div");
    row.className = "item";

    const when = document.createElement("span");
    when.className = "when";
    const at = new Date(item.at);
    when.textContent = String(at.getHours()).padStart(2, "0") + ":" + String(at.getMinutes()).padStart(2, "0");

    const what = document.createElement("span");
    what.className = "what";
    what.textContent = item.text;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = copy.delete || "删";
    remove.title = "删掉这条";
    remove.addEventListener("click", async () => {
      await window.petHost.calendarRemove(item.id);
      await refresh();
    });

    row.append(when, what, remove);
    dayListEl.append(row);
  }

  if (entry.journal) {
    const journal = document.createElement("div");
    journal.className = "journal";
    journal.textContent = entry.journal;
    dayListEl.append(journal);
  }

  // An empty day stays empty: no placeholder line under the calendar.
}

async function refresh() {
  const next = await window.petHost.calendarList();
  if (next) data = { schedules: next.schedules || [], journal: next.journal || [] };
  renderGrid();
  renderDay();
}

document.getElementById("prev").addEventListener("click", () => {
  view = new Date(view.getFullYear(), view.getMonth() - 1, 1);
  renderGrid();
});

document.getElementById("next").addEventListener("click", () => {
  view = new Date(view.getFullYear(), view.getMonth() + 1, 1);
  renderGrid();
});

window.petHost.onCalendarChanged(() => refresh());
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.close();
});

renderWeek();
window.petHost
  .uiCopy()
  .then((next) => {
    if (next) copy = next;
    renderDay();
  })
  .catch(() => {});
refresh().catch(() => {});
