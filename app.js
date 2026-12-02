"use strict";

// ---------- config ----------
const TIMES = [10, 15, 20, 30, 45, 60];
const GROUPS = [
  { id: "full", label: "Full body" },
  { id: "chest", label: "Chest" },
  { id: "back", label: "Back" },
  { id: "shoulders", label: "Shoulders" },
  { id: "arms", label: "Arms" },
  { id: "legs", label: "Legs" },
  { id: "glutes", label: "Glutes" },
  { id: "core", label: "Core / Abs" },
];
const FULL_BODY_ORDER = ["legs", "chest", "back", "shoulders", "glutes", "arms", "core"];
const EQUIP = [
  { id: "gym", label: "Full gym", allows: ["gym", "dumbbell", "body"] },
  { id: "dumbbell", label: "Dumbbells", allows: ["dumbbell", "body"] },
  { id: "body", label: "Bodyweight", allows: ["body"] },
];
const WORK_SEC = 45;          // rough time to perform one set
const TRANSITION_SEC = 60;    // setting up between exercises

// ---------- storage (safe) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// ---------- state ----------
const settings = store.get("settings", { time: 30, groups: [], equip: "gym" });
settings.unit ??= "lb";
let plan = null;      // { time, groups, equip, warmup:[], items:[{ex, sets, rest}] }
let session = null;   // { plan, idx, setsDone:[], weights:[[...]], curWeight:[], unit, startedAt, restEndsAt }
let ticker = null;
let wakeLock = null;

const $ = (id) => document.getElementById(id);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const groupLabel = (id) => GROUPS.find((g) => g.id === id)?.label ?? id;

function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("hidden", s.id !== id));
  window.scrollTo(0, 0);
}

// ---------- setup screen ----------
function renderSetup() {
  $("timeChips").innerHTML = TIMES.map((t) =>
    `<button class="chip" role="radio" aria-checked="${settings.time === t}" data-time="${t}">${t} min</button>`).join("");
  $("groupChips").innerHTML = GROUPS.map((g) =>
    `<button class="chip" aria-pressed="${settings.groups.includes(g.id)}" data-group="${g.id}">${g.label}</button>`).join("");
  $("equipChips").innerHTML = EQUIP.map((e) =>
    `<button class="chip" role="radio" aria-checked="${settings.equip === e.id}" data-equip="${e.id}">${e.label}</button>`).join("");
  $("buildBtn").disabled = settings.groups.length === 0;
}

$("timeChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-time]"); if (!b) return;
  settings.time = +b.dataset.time; store.set("settings", settings); renderSetup();
});
$("groupChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-group]"); if (!b) return;
  const id = b.dataset.group;
  if (id === "full") settings.groups = settings.groups.includes("full") ? [] : ["full"];
  else {
    settings.groups = settings.groups.filter((g) => g !== "full");
    settings.groups = settings.groups.includes(id) ? settings.groups.filter((g) => g !== id) : [...settings.groups, id];
  }
  store.set("settings", settings); renderSetup();
});
$("equipChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-equip]"); if (!b) return;
  settings.equip = b.dataset.equip; store.set("settings", settings); renderSetup();
});

// ---------- workout generator ----------
function setScheme(ex, time) {
  const short = time <= 20;
  const sets = time <= 10 ? 2 : ex.type === "compound" && time >= 45 ? 4 : 3;
  const rest = ex.type === "compound" ? (short ? 60 : 90) : (short ? 40 : 60);
  return { sets, rest };
}
const itemSeconds = (it) => it.sets * WORK_SEC + (it.sets - 1) * it.rest + TRANSITION_SEC;
const warmupMinutes = (time) => (time <= 15 ? 3 : 5);

function candidatesFor(group, equip, exclude = new Set()) {
  const allowed = EQUIP.find((e) => e.id === equip).allows;
  const pool = EXERCISES.filter((x) => x.group === group && allowed.includes(x.equip) && !exclude.has(x.name));
  // prefer the "best" equipment first (gym > dumbbell > body), compounds before isolations, random within
  const rank = (x) => (x.type === "compound" ? 0 : 10) + allowed.indexOf(x.equip);
  return shuffle(pool).sort((a, b) => rank(a) - rank(b) + (Math.random() - 0.5) * 1.5);
}

function buildPlan() {
  const { time, equip } = settings;
  const groups = settings.groups.includes("full") ? FULL_BODY_ORDER : settings.groups;
  const budget = (time - warmupMinutes(time)) * 60;
  const queues = Object.fromEntries(groups.map((g) => [g, candidatesFor(g, equip)]));
  const items = [];
  let used = 0;
  let progress = true;
  while (progress) {
    progress = false;
    for (const g of groups) {
      // take the first exercise in this group's queue that still fits the time left
      const q = queues[g];
      const k = q.findIndex((ex) => items.length === 0 || used + itemSeconds({ ex, ...setScheme(ex, time) }) <= budget + 60);
      if (k === -1) continue;
      const [ex] = q.splice(k, 1);
      const it = { ex, ...setScheme(ex, time) };
      items.push(it); used += itemSeconds(it); progress = true;
    }
  }
  // order: compounds first, then isolations, core last
  items.sort((a, b) => (a.ex.group === "core") - (b.ex.group === "core") || (a.ex.type === "isolation") - (b.ex.type === "isolation"));
  const warmup = [...new Set(groups.slice(0, 3).flatMap((g) => WARMUPS[g]))].slice(0, 4);
  plan = { time, groups, equip, warmup, items };
}

function estMinutes(p) {
  return Math.round(warmupMinutes(p.time) + p.items.reduce((s, it) => s + itemSeconds(it), 0) / 60);
}

function lastBadge(name) {
  const l = lastLog(name); if (!l) return "";
  const top = Math.max(...l.sets.filter((w) => w != null));
  return ` · <span class="ex-last">last ${top} ${l.unit}</span>`;
}

function renderPlan() {
  const names = settings.groups.includes("full") ? "Full body" : plan.groups.map(groupLabel).join(" + ");
  $("planSummary").innerHTML = `<strong>${names}</strong> · ~${estMinutes(plan)} min · ${plan.items.length} exercises`;
  $("warmup").innerHTML = `<h3>Warm-up (${warmupMinutes(plan.time)} min)</h3><ul>${plan.warmup.map((w) => `<li>${w}</li>`).join("")}</ul>`;
  $("exerciseList").innerHTML = plan.items.map((it, i) => `
    <li>
      <div class="ex-num">${i + 1}</div>
      <div class="ex-body">
        <div class="ex-name">${it.ex.name}</div>
        <div class="ex-meta">${it.sets} × ${it.ex.reps} · rest ${it.rest}s · ${groupLabel(it.ex.group)}${lastBadge(it.ex.name)}</div>
      </div>
      <button class="swap" data-swap="${i}" aria-label="Swap ${it.ex.name}">Swap</button>
    </li>`).join("");
}

$("exerciseList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-swap]"); if (!b) return;
  const i = +b.dataset.swap;
  const cur = plan.items[i].ex;
  const used = new Set(plan.items.map((it) => it.ex.name));
  const alt = candidatesFor(cur.group, plan.equip, used)[0];
  if (!alt) { b.textContent = "No alt"; return; }
  plan.items[i] = { ex: alt, ...setScheme(alt, plan.time) };
  renderPlan();
});

$("buildBtn").addEventListener("click", () => { buildPlan(); renderPlan(); show("plan"); });
$("shuffleBtn").addEventListener("click", () => { buildPlan(); renderPlan(); });
$("backToSetup").addEventListener("click", () => show("setup"));

// ---------- weights ----------
const parseW = (v) => { const n = parseFloat(String(v).replace(",", ".")); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const stepFor = (unit) => (unit === "kg" ? 2.5 : 5);
const histExercises = (h) => h.exercises.map((e) => (typeof e === "string" ? { name: e, sets: [], unit: "lb" } : e));
const fmtSets = (e) => {
  const ws = e.sets.filter((w) => w != null);
  if (!ws.length) return e.sets.length ? `${e.sets.length} sets` : "";
  return `${e.sets.map((w) => (w == null ? "BW" : w)).join(" · ")} ${e.unit}`;
};
// most recent logged weights for an exercise, from history
function lastLog(name) {
  for (const h of store.get("history", [])) {
    const e = histExercises(h).find((x) => x.name === name && x.sets.some((w) => w != null));
    if (e) return { ...e, date: h.date };
  }
  return null;
}

// ---------- active workout ----------
function startSession() {
  session = { plan, idx: 0, setsDone: plan.items.map(() => 0), startedAt: Date.now(), restEndsAt: null };
  ensureWeights();
  saveSession(); enterActive();
}
function saveSession() { store.set("session", session); }
// fills in weight fields (also upgrades a session saved by the older version of the app)
function ensureWeights() {
  session.unit ??= settings.unit;
  session.weights ??= session.plan.items.map(() => []);
  session.curWeight ??= session.plan.items.map((it) => {
    const last = lastLog(it.ex.name);
    const w = last ? [...last.sets].reverse().find((x) => x != null) : null;
    return w ?? "";
  });
}

function enterActive() {
  show("active"); renderActive(); requestWakeLock();
  clearInterval(ticker); ticker = setInterval(tick, 250);
}

function renderActive() {
  const { plan: p, idx, setsDone } = session;
  const it = p.items[idx];
  const totalSets = p.items.reduce((s, x) => s + x.sets, 0);
  const doneSets = setsDone.reduce((s, x) => s + x, 0);
  $("progressText").textContent = `Exercise ${idx + 1} of ${p.items.length}`;
  $("progressBar").style.width = `${(doneSets / totalSets) * 100}%`;
  $("activeGroup").textContent = groupLabel(it.ex.group);
  $("activeName").textContent = it.ex.name;
  $("activeCue").textContent = it.ex.cue;
  $("activeReps").textContent = it.ex.reps;
  const ws = session.weights[idx];
  $("setDots").innerHTML = Array.from({ length: it.sets }, (_, i) => {
    const done = i < setsDone[idx];
    const label = done ? (ws[i] == null ? "BW" : ws[i]) : "";
    return `<button class="set-dot" data-set="${i}" ${done ? "" : "disabled"} aria-label="Set ${i + 1}${done ? `, ${label}` : ""}">
      <span class="${done ? "done" : i === setsDone[idx] ? "current" : ""}">${i + 1}</span><small>${label}</small></button>`;
  }).join("");
  const input = $("weightInput");
  if (document.activeElement !== input) input.value = session.curWeight[idx];
  input.placeholder = it.ex.equip === "body" ? "BW" : "0";
  $("unitBtn").textContent = session.unit;
  const st = stepFor(session.unit);
  $("wMinus").textContent = `−${st}`; $("wPlus").textContent = `+${st}`;
  const last = lastLog(it.ex.name);
  $("lastTime").innerHTML = last
    ? `Last time (${new Date(last.date).toLocaleDateString([], { month: "short", day: "numeric" })}): <strong>${fmtSets(last)}</strong>`
    : (it.ex.equip === "body" ? "Leave blank for bodyweight, or enter added weight." : "");
  const exDone = setsDone[idx] >= it.sets;
  const allDone = doneSets >= totalSets;
  $("doneSetBtn").textContent = allDone ? "Finish workout" : exDone ? "Next exercise ›" : `Done set ${setsDone[idx] + 1}`;
  $("prevBtn").disabled = idx === 0;
  $("nextBtn").disabled = idx === p.items.length - 1;
  tick();
}

function tick() {
  if (!session) return;
  $("elapsed").textContent = fmt((Date.now() - session.startedAt) / 1000);
  const panel = $("restPanel");
  if (session.restEndsAt) {
    const left = (session.restEndsAt - Date.now()) / 1000;
    if (left <= 0) { session.restEndsAt = null; saveSession(); panel.classList.add("hidden"); alertRestOver(); return; }
    panel.classList.remove("hidden");
    panel.classList.toggle("ending", left <= 10);
    $("restTime").textContent = fmt(Math.ceil(left));
  } else panel.classList.add("hidden");
}

function nextIncomplete() {
  const { plan: p, setsDone } = session;
  for (let k = 1; k <= p.items.length; k++) {
    const j = (session.idx + k) % p.items.length;
    if (setsDone[j] < p.items[j].sets) return j;
  }
  return -1;
}

$("doneSetBtn").addEventListener("click", () => {
  unlockAudio();
  const { plan: p, idx, setsDone } = session;
  const it = p.items[idx];
  if (setsDone[idx] < it.sets) {
    session.weights[idx][setsDone[idx]] = parseW(session.curWeight[idx]);
    setsDone[idx]++;
    const anyLeft = nextIncomplete() !== -1 || setsDone[idx] < it.sets;
    if (anyLeft) session.restEndsAt = Date.now() + it.rest * 1000;
    if (setsDone[idx] >= it.sets) { const n = nextIncomplete(); if (n !== -1) session.idx = n; }
  } else {
    const n = nextIncomplete();
    if (n === -1) return finishSession();
    session.idx = n;
  }
  if (nextIncomplete() === -1 && setsDone[session.idx] >= p.items[session.idx].sets) { saveSession(); return finishSession(); }
  saveSession(); renderActive();
});
$("weightInput").addEventListener("input", (e) => { session.curWeight[session.idx] = e.target.value; saveSession(); });
$("weightInput").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
function bump(dir) {
  const st = stepFor(session.unit);
  const cur = parseW(session.curWeight[session.idx]) ?? 0;
  session.curWeight[session.idx] = Math.max(0, Math.round((cur + dir * st) * 100) / 100);
  saveSession(); renderActive();
}
$("wMinus").addEventListener("click", () => bump(-1));
$("wPlus").addEventListener("click", () => bump(1));
$("unitBtn").addEventListener("click", () => {
  session.unit = settings.unit = session.unit === "lb" ? "kg" : "lb";
  store.set("settings", settings); saveSession(); renderActive();
});
$("setDots").addEventListener("click", (e) => {
  const b = e.target.closest("[data-set]"); if (!b || b.disabled) return;
  const i = +b.dataset.set, cur = session.weights[session.idx][i];
  const v = prompt(`Weight for set ${i + 1} (${session.unit}). Leave blank for bodyweight.`, cur ?? "");
  if (v === null) return;
  session.weights[session.idx][i] = parseW(v);
  saveSession(); renderActive();
});
$("prevBtn").addEventListener("click", () => { session.idx = Math.max(0, session.idx - 1); saveSession(); renderActive(); });
$("nextBtn").addEventListener("click", () => { session.idx = Math.min(session.plan.items.length - 1, session.idx + 1); saveSession(); renderActive(); });
$("restSkip").addEventListener("click", () => { session.restEndsAt = null; saveSession(); tick(); });
$("restPlus").addEventListener("click", () => { if (session.restEndsAt) session.restEndsAt += 15000; saveSession(); tick(); });
$("restMinus").addEventListener("click", () => { if (session.restEndsAt) session.restEndsAt -= 15000; saveSession(); tick(); });
$("endBtn").addEventListener("click", () => { if (confirm("End this workout? Progress so far will be saved to history.")) finishSession(); });

function finishSession() {
  clearInterval(ticker); releaseWakeLock();
  const { plan: p, setsDone, startedAt } = session;
  const mins = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
  const sets = setsDone.reduce((s, x) => s + x, 0);
  const exercises = p.items.map((it, i) => ({ name: it.ex.name, sets: session.weights[i].slice(0, setsDone[i]), unit: session.unit }))
    .filter((e) => e.sets.length > 0);
  const hist = store.get("history", []);
  hist.unshift({ date: Date.now(), mins, sets, groups: settings.groups.includes("full") ? ["full"] : p.groups, exercises });
  store.set("history", hist.slice(0, 100));
  store.del("session"); session = null;
  $("doneStats").textContent = `${mins} min · ${sets} sets · ${exercises.length} exercises`;
  show("done");
}
$("againBtn").addEventListener("click", () => { renderSetup(); show("setup"); });
$("startBtn").addEventListener("click", () => { unlockAudio(); startSession(); });

// ---------- rest alert: vibrate + beep ----------
let audioCtx = null;
function unlockAudio() { try { audioCtx ??= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {} }
function alertRestOver() {
  try { navigator.vibrate?.([300, 120, 300]); } catch {}
  if (!audioCtx) return;
  [0, 0.25].forEach((t) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
    const s = audioCtx.currentTime + t;
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.4, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.2);
    o.start(s); o.stop(s + 0.22);
  });
}

// ---------- keep screen awake during a workout ----------
async function requestWakeLock() { try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} }
function releaseWakeLock() { try { wakeLock?.release(); } catch {} wakeLock = null; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && session) { requestWakeLock(); tick(); } });

// ---------- history ----------
function renderHistory() {
  const hist = store.get("history", []);
  $("historyList").innerHTML = hist.length ? hist.map((h) => `
    <li><div class="when">${new Date(h.date).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
    <div><strong>${h.groups.map(groupLabel).join(" + ")}</strong> · ${h.mins} min · ${h.sets} sets</div>
    ${histExercises(h).map((e) => `<div class="hist-ex"><span>${e.name}</span><span>${fmtSets(e)}</span></div>`).join("")}</li>`).join("")
    : `<li class="muted">No workouts yet. Go lift something!</li>`;
}
let returnTo = "setup";
$("historyBtn").addEventListener("click", () => {
  const cur = document.querySelector(".screen:not(.hidden)")?.id;
  if (cur === "history") return;
  returnTo = cur || "setup"; renderHistory(); show("history");
});
$("historyBack").addEventListener("click", () => show(returnTo));
$("clearHistory").addEventListener("click", () => { if (confirm("Delete all workout history?")) { store.del("history"); renderHistory(); } });

// ---------- boot ----------
renderSetup();
const saved = store.get("session", null);
if (saved && saved.plan) { session = saved; plan = saved.plan; ensureWeights(); enterActive(); }
else show("setup");

if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  // when an update is installed, reload once so the new version shows (an in-progress workout resumes)
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) location.reload(); });
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
