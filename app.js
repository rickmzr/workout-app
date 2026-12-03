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
const MAX_HISTORY = 2000;   // workouts kept on the phone
const WORK_SEC = 45;          // rough time to perform one set
const TRANSITION_SEC = 60;    // setting up between exercises

// ---------- storage (safe) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// ---------- state ----------
const settings = { time: 30, groups: [], equip: "gym", ...store.get("settings", {}) };
if (!Array.isArray(settings.groups)) settings.groups = [];
settings.unit ??= "lb";
settings.theme ??= "auto";

// ---------- theme ----------
const THEMES = [{ id: "auto", label: "Auto" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }];
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const root = document.documentElement;
  if (settings.theme === "auto") delete root.dataset.theme; else root.dataset.theme = settings.theme;
  // match the phone's status bar to the page background
  const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}
darkQuery.addEventListener?.("change", applyTheme);
applyTheme();
let plan = null;      // { time, groups, equip, warmup:[], items:[{ex, sets, rest}] }
let session = null;   // { plan, idx, setsDone:[], weights:[[...]], reps:[[...]], curWeight:[], curReps:[], unit, startedAt, restEndsAt }
let ticker = null;
let wakeLock = null;

const $ = (id) => document.getElementById(id);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const groupLabel = (id) => GROUPS.find((g) => g.id === id)?.label ?? id;

function show(id) {
  if (id === "setup") renderStreakLine();
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("hidden", s.id !== id));
  window.scrollTo(0, 0);
}

// ---------- setup screen ----------
function renderSetup() {
  $("timeChips").innerHTML = TIMES.map((t) =>
    `<button class="chip" role="radio" aria-checked="${settings.time === t}" data-time="${t}">${t} min</button>`).join("");
  const trained = lastTrainedByGroup();
  $("groupChips").innerHTML = GROUPS.map((g) => {
    const r = g.id === "full" ? "" : recentLabel(trained[g.id]);
    return `<button class="chip" aria-pressed="${settings.groups.includes(g.id)}" data-group="${g.id}">${g.label}${r ? `<small class="recent">${r}</small>` : ""}</button>`;
  }).join("");
  $("equipChips").innerHTML = EQUIP.map((e) =>
    `<button class="chip" role="radio" aria-checked="${settings.equip === e.id}" data-equip="${e.id}">${e.label}</button>`).join("");
  $("buildBtn").disabled = settings.groups.length === 0;
  renderStreakLine();
  $("themeChips").innerHTML = THEMES.map((t) =>
    `<button class="chip" role="radio" aria-checked="${settings.theme === t.id}" data-theme-id="${t.id}">${t.label}</button>`).join("");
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
$("themeChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme-id]"); if (!b) return;
  settings.theme = b.dataset.themeId; store.set("settings", settings); applyTheme(); renderSetup();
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

// ---------- exercise lookup (built-in + your own variations) ----------
const customExercises = () => store.get("customExercises", []);
const findExercise = (name) => EXERCISES.find((e) => e.name === name) || customExercises().find((e) => e.name === name);

// ---------- what your history says ----------
const DAY_MS = 86400000;
const REGULAR_DAYS = 28;   // a main lift done in the last 4 weeks is one of your "regulars"
const ROTATE_DAYS = 7;     // accessories done in the last week get rotated out
// per exercise: how often it was done in the last 4 weeks, and when it was last done
function exerciseStats() {
  const stats = new Map(), now = Date.now();
  for (const h of store.get("history", [])) for (const e of histExercises(h)) {
    const st = stats.get(e.name) || { recent: 0, last: 0 };
    if (now - h.date < REGULAR_DAYS * DAY_MS) st.recent++;
    st.last = Math.max(st.last, h.date);
    stats.set(e.name, st);
  }
  return stats;
}
const isRegular = (ex, stats) => ex.type === "compound" && (stats.get(ex.name)?.recent ?? 0) > 0;
// last time each body part was trained, from the exercises logged (so full-body days count too)
function lastTrainedByGroup() {
  const byName = new Map([...EXERCISES, ...customExercises()].map((x) => [x.name, x.group])), out = {};
  for (const h of store.get("history", [])) for (const e of histExercises(h)) {
    const g = byName.get(e.name);
    if (g && !(out[g] >= h.date)) out[g] = h.date;
  }
  return out;
}
const daysAgo = (t) => Math.round((dayStart(Date.now()) - dayStart(t)) / DAY_MS);
function recentLabel(t) {
  const d = t ? daysAgo(t) : Infinity;
  return d === 0 ? "trained today" : d === 1 ? "trained yesterday" : d === 2 ? "trained 2 days ago" : "";
}

// mode "history": keep your regular main lifts and rotate recently-done accessories; "fresh": ignore regulars
function candidatesFor(group, equip, exclude = new Set(), mode = "history") {
  const allowed = EQUIP.find((e) => e.id === equip).allows;
  const pool = EXERCISES.filter((x) => x.group === group && allowed.includes(x.equip) && !exclude.has(x.name));
  const stats = exerciseStats(), now = Date.now();
  // prefer the "best" equipment first (gym > dumbbell > body), compounds before isolations, random within
  const score = (x) => {
    let r = (x.type === "compound" ? 0 : 10) + allowed.indexOf(x.equip) + Math.random() * 1.5;
    const st = stats.get(x.name);
    if (x.type === "compound") {
      if (mode === "history" && isRegular(x, stats)) r -= 4 + Math.min(st.recent, 4) * 0.5;
    } else if (st && now - st.last < ROTATE_DAYS * DAY_MS) r += 3;   // did it this week: try something else
    else if (!st || now - st.last > 2 * ROTATE_DAYS * DAY_MS) r -= 1; // not done in a while: bring it back
    return r;
  };
  return pool.map((x) => [score(x), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}

function buildPlan(mode = "history") {
  const { time, equip } = settings;
  const groups = settings.groups.includes("full") ? FULL_BODY_ORDER : settings.groups;
  const budget = (time - warmupMinutes(time)) * 60;
  // per body part: two main lifts, then an accessory, then whatever ranks next
  const queues = Object.fromEntries(groups.map((g) => {
    const q = candidatesFor(g, equip, new Set(), mode);
    const k = q.findIndex((x) => x.type === "isolation");
    if (k > 2) q.splice(2, 0, ...q.splice(k, 1));
    return [g, q];
  }));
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
  plan = { time, groups, equip, warmup, items, mode };
}

function estMinutes(p) {
  return Math.round(warmupMinutes(p.time) + p.items.reduce((s, it) => s + itemSeconds(it), 0) / 60);
}

function lastBadge(name) {
  const ex = findExercise(name);
  const sug = ex && suggestFor(ex, settings.unit);
  if (sug?.w != null && sug.kind !== "same") return ` · <span class="ex-last">next ${sug.w} ${settings.unit} ${sug.kind === "up" ? "↑" : "↓"}</span>`;
  const l = lastLog(name); if (!l) return "";
  const ws = l.sets.filter((w) => w != null);
  if (ws.length) {
    const top = Math.max(...ws), i = l.sets.indexOf(top), r = l.reps?.[i];
    return ` · <span class="ex-last">last ${top} ${l.unit}${r != null ? ` × ${r}` : ""}</span>`;
  }
  const rs = (l.reps || []).filter((r) => r != null);
  return rs.length ? ` · <span class="ex-last">last ${Math.max(...rs)} reps</span>` : "";
}

function renderPlan() {
  const names = settings.groups.includes("full") ? "Full body" : plan.groups.map(groupLabel).join(" + ");
  $("planSummary").innerHTML = `<strong>${names}</strong> · ~${estMinutes(plan)} min · ${plan.items.length} exercises`;
  const stats = exerciseStats();
  const regulars = plan.items.filter((it) => isRegular(it.ex, stats)).length;
  const recent = Object.entries(lastTrainedByGroup()).filter(([g, t]) => plan.groups.includes(g) && daysAgo(t) <= 1).map(([g]) => groupLabel(g));
  const notes = [];
  if (plan.mode === "history" && regulars) notes.push(`Kept ${regulars === 1 ? "your regular main lift" : `${regulars} of your regular main lifts`} so you can keep adding weight. Accessories rotate so you don't repeat last week's. Tap <strong>Shuffle</strong> for a fresh mix.`);
  if (plan.mode === "fresh") notes.push("Fresh mix. Go back and build again to get your regular lifts.");
  if (recent.length) notes.push(`You trained ${recent.join(" and ").toLowerCase()} in the last day or so. Go a bit lighter if ${recent.length > 1 ? "they're" : "it's"} still sore.`);
  $("planNote").innerHTML = notes.map((n) => `<p>${n}</p>`).join("");
  $("planNote").classList.toggle("hidden", !notes.length);
  $("warmup").innerHTML = `<h3>Warm-up (${warmupMinutes(plan.time)} min)</h3><ul>${plan.warmup.map((w) => `<li>${w}</li>`).join("")}</ul>`;
  $("exerciseList").innerHTML = plan.items.map((it, i) => `
    <li>
      <div class="ex-num">${i + 1}</div>
      <div class="ex-body">
        <button class="ex-name" data-demo="${i}">${it.ex.name} <span class="demo-ico" aria-hidden="true">▶</span></button>
        <div class="ex-meta">${isRegular(it.ex, stats) ? `<span class="ex-reg">regular</span> ` : ""}${it.sets} × ${it.ex.reps} · rest ${it.rest}s · ${groupLabel(it.ex.group)}${lastBadge(it.ex.name)}</div>
      </div>
      <button class="swap" data-swap="${i}" aria-label="Swap ${it.ex.name}">Swap</button>
    </li>`).join("");
}

$("exerciseList").addEventListener("click", (e) => {
  const demo = e.target.closest("[data-demo]");
  if (demo) { openForm(plan.items[+demo.dataset.demo].ex); return; }
  const b = e.target.closest("[data-swap]"); if (!b) return;
  openChange({ where: "plan", idx: +b.dataset.swap });
});

$("buildBtn").addEventListener("click", () => { buildPlan(); renderPlan(); show("plan"); });
$("shuffleBtn").addEventListener("click", () => { buildPlan("fresh"); renderPlan(); });
$("backToSetup").addEventListener("click", () => show("setup"));

// ---------- weights & reps ----------
const parseW = (v) => { const n = parseFloat(String(v).replace(",", ".")); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const parseR = (v) => { const n = parseInt(String(v), 10); return Number.isFinite(n) && n >= 0 ? n : null; };
// timed holds like "30s" or "30s/side" don't get a reps box
const isTimed = (target) => /\d+s(\/|$)/.test(target);
const firstNum = (target) => parseR(String(target).match(/\d+/)?.[0]);
const hasData = (e) => e.sets.some((w) => w != null) || (e.reps || []).some((r) => r != null);
// one set as text: "140×8", "140", "BW×12" or "12"
function setStr(w, r, bwOnly) {
  if (w == null && r == null) return "✓";
  if (r == null) return `${w}`;
  if (w == null) return bwOnly ? `${r}` : `BW×${r}`;
  return `${w}×${r}`;
}
const stepFor = (unit) => (unit === "kg" ? 2.5 : 5);
const histExercises = (h) => h.exercises.map((e) => (typeof e === "string" ? { name: e, sets: [], unit: "lb" } : e));
const fmtSets = (e) => {
  const reps = e.reps || [];
  const anyW = e.sets.some((w) => w != null), anyR = reps.some((r) => r != null);
  if (!anyW && !anyR) return e.sets.length ? `${e.sets.length} sets` : "";
  const txt = e.sets.map((w, i) => setStr(w == null && anyW && reps[i] == null ? "BW" : w, reps[i], !anyW)).join(" · ");
  return `${txt} ${anyW ? e.unit : "reps"}`;
};
// most recent logged weights for an exercise, from history
function lastLog(name) {
  for (const h of store.get("history", [])) {
    const e = histExercises(h).find((x) => x.name === name && hasData(x));
    if (e) return { ...e, date: h.date };
  }
  return null;
}

// ---------- next-weight suggestions (double progression) ----------
// Stay at a weight until you hit the top of the rep range on every working set, then go up.
// Miss the bottom of the range two sessions in a row at the same weight: drop ~10% and build back.
function exerciseLogs(name) {
  const out = [];
  for (const h of store.get("history", [])) {
    const e = histExercises(h).find((x) => x.name === name && hasData(x));
    if (e) out.push({ ...e, date: h.date });
  }
  return out;
}
function repRange(target) {
  if (isTimed(target)) return null;
  const m = String(target).match(/(\d+)\s*-\s*(\d+)/);
  if (m) return [+m[1], +m[2]];
  const n = firstNum(target);
  return n ? [n, n] : null;
}
function incrementFor(ex, unit) {
  const bigLower = ex.equip === "gym" && ex.type === "compound" && (ex.group === "legs" || ex.group === "glutes");
  return unit === "kg" ? (bigLower ? 5 : 2.5) : (bigLower ? 10 : 5);
}
const roundTo = (n, step) => Math.round(n / step) * step;
// working sets of one logged session, converted to `unit`
function workingSets(log, unit) {
  const reps = log.reps || [];
  // a weight logged in the other unit is converted and snapped to a real plate step (2.5 kg / 5 lb)
  const conv = (w) => (log.unit === unit ? w : roundTo(convert(w, log.unit, unit), unit === "kg" ? 2.5 : 5));
  const sets = log.sets.map((w, i) => ({ w: w == null ? null : conv(w), r: reps[i] ?? null }));
  const ws = sets.filter((s) => s.w != null);
  if (!ws.length) return { top: null, reps: sets.map((s) => s.r).filter((r) => r != null) };
  const top = Math.max(...ws.map((s) => s.w));
  return { top, reps: ws.filter((s) => s.w === top).map((s) => s.r).filter((r) => r != null) };
}
function suggestFor(ex, unit) {
  const logs = exerciseLogs(ex.name);
  if (!logs.length || isTimed(ex.reps)) return null;
  const range = repRange(ex.reps);
  const cur = workingSets(logs[0], unit);
  // bodyweight: beat your best set
  if (cur.top == null) {
    if (!cur.reps.length) return null;
    const best = Math.max(...cur.reps);
    return { w: null, reps: best + 1, kind: "up", text: `Beat your best set: aim for <strong>${best + 1}+ reps</strong> (last best ${best}).` };
  }
  const top = cur.top;
  if (!range || !cur.reps.length) return { w: top, reps: null, kind: "same", text: `Start at <strong>${top} ${unit}</strong>, same as last time. Log your reps to get suggestions.` };
  const [lo, hi] = range;
  if (cur.reps.every((r) => r >= hi)) {
    const w = top + incrementFor(ex, unit);
    return { w, reps: lo, kind: "up", text: `Go up to <strong>${w} ${unit}</strong>. You hit ${hi}+ reps on every set last time.` };
  }
  if (cur.reps.some((r) => r < lo)) {
    const prev = logs[1] ? workingSets(logs[1], unit) : null;
    if (prev && prev.top === top && prev.reps.some((r) => r < lo)) {
      const w = Math.max(0, roundTo(top * 0.9, unit === "kg" ? 2.5 : 5));
      return { w, reps: hi, kind: "down", text: `Drop to <strong>${w} ${unit}</strong> and build back up. You missed ${lo} reps at ${top} two sessions in a row.` };
    }
    return { w: top, reps: lo, kind: "same", text: `Stay at <strong>${top} ${unit}</strong> and aim for ${lo}+ reps on every set.` };
  }
  const aim = Math.min(hi, Math.min(...cur.reps) + 1);
  return { w: top, reps: aim, kind: "same", text: `Stay at <strong>${top} ${unit}</strong> and add a rep: aim for ${aim}+ on every set.` };
}

// ---------- personal records ----------
// best weight, best estimated 1-rep max and best bodyweight reps across logs, converted to `unit`
function bestsOf(logs, unit) {
  const b = { any: false, w: null, e1: null, e1set: null, reps: null };
  for (const log of logs) {
    const reps = log.reps || [];
    log.sets.forEach((raw, i) => {
      const r = reps[i] ?? null;
      if (raw == null && r == null) return;
      b.any = true;
      if (raw == null) { if (r != null && (b.reps == null || r > b.reps)) b.reps = r; return; }
      const w = convert(raw, log.unit, unit);
      if (b.w == null || w > b.w) b.w = w;
      if (r > 0 && w > 0) { const e = epley(w, r); if (b.e1 == null || e > b.e1) { b.e1 = e; b.e1set = { w, r }; } }
    });
  }
  return b;
}
const logsIn = (hist, name) => hist.flatMap((h) => histExercises(h).filter((x) => x.name === name && hasData(x)));
// a new record for one exercise of a finished workout, compared with everything before it
function prFor(e, hist) {
  const prior = bestsOf(logsIn(hist, e.name), e.unit);
  if (!prior.any) return null;   // first time doing it: nothing to beat yet
  const cur = bestsOf([e], e.unit);
  const pr = (kind, value, prev, extra) => ({ name: e.name, kind, value, prev, unit: e.unit, ...extra });
  if (cur.w != null && prior.w != null && cur.w > prior.w + 0.25) return pr("weight", cur.w, prior.w);
  if (cur.e1 != null && prior.e1 != null && cur.e1 > prior.e1 + 0.25)
    return pr("e1rm", roundHalf(cur.e1), roundHalf(prior.e1), { w: cur.e1set.w, r: cur.e1set.r });
  if (cur.w == null && cur.reps != null && prior.reps != null && cur.reps > prior.reps) return pr("reps", cur.reps, prior.reps);
  return null;
}
function prText(p) {
  if (p.kind === "weight") return `<strong>${p.value} ${p.unit}</strong> top set <span class="muted">(was ${p.prev})</span>`;
  if (p.kind === "e1rm") return `<strong>${p.w} ${p.unit} × ${p.r}</strong> · est. 1RM ${p.value} <span class="muted">(was ${p.prev})</span>`;
  return `<strong>${p.value} reps</strong> in one set <span class="muted">(was ${p.prev})</span>`;
}
// does one set beat everything logged before this workout? (for the live pop-up)
function setIsPr(name, unit, w, r) {
  const prior = bestsOf(logsIn(store.get("history", []), name), unit);
  if (!prior.any) return false;
  if (w != null) {
    if (prior.w != null && w > prior.w + 0.25) return true;
    return r > 0 && prior.e1 != null && epley(w, r) > prior.e1 + 0.25;
  }
  return r != null && prior.w == null && prior.reps != null && r > prior.reps;
}
let toastTimer = null;
function showToast(html) {
  const t = $("toast");
  t.innerHTML = html; t.classList.remove("hidden", "pop"); void t.offsetWidth; t.classList.add("pop");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), 2800);
}

// ---------- streak (weeks with at least one workout, weeks start Monday) ----------
function dayStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; }
function weekStart(t) { const d = dayStart(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
const addWeeks = (ws, n) => { const d = new Date(ws); d.setDate(d.getDate() + 7 * n); return d.getTime(); };
function streakInfo(hist = store.get("history", [])) {
  const weeks = new Set(hist.map((h) => weekStart(h.date)));
  const now = weekStart(Date.now());
  const thisWeek = hist.filter((h) => weekStart(h.date) === now).length;
  // this week still counts as "in progress": an empty current week doesn't break the streak yet
  let w = weeks.has(now) ? now : addWeeks(now, -1), current = 0;
  while (weeks.has(w)) { current++; w = addWeeks(w, -1); }
  let best = 0, run = 0, prev = null;
  for (const k of [...weeks].sort((a, b) => a - b)) {
    run = prev != null && addWeeks(prev, 1) === k ? run + 1 : 1;
    best = Math.max(best, run); prev = k;
  }
  return { current, best, thisWeek, total: hist.length, activeNow: weeks.has(now) };
}
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function streakLineText(s) {
  if (!s.total) return "";
  const wk = `${plural(s.thisWeek, "workout")} this week`;
  if (!s.current) return `${wk} · train this week to start a streak`;
  return `🔥 ${s.current}-week streak · ${s.activeNow ? wk : "train this week to keep it going"}`;
}
function renderStreakLine() {
  const txt = streakLineText(streakInfo());
  $("streakLine").textContent = txt;
  $("streakLine").classList.toggle("hidden", !txt);
}

// ---------- active workout ----------
function startSession() {
  session = { plan, idx: 0, setsDone: plan.items.map(() => 0), startedAt: Date.now(), restEndsAt: null };
  ensureWeights();
  saveSession(); enterActive();
}
function saveSession() { store.set("session", session); scheduleRestAlert(); }
// fills in weight fields (also upgrades a session saved by the older version of the app)
function ensureWeights() {
  session.unit ??= settings.unit;
  session.weights ??= session.plan.items.map(() => []);
  session.curWeight ??= session.plan.items.map((it) => startWeight(it.ex) ?? "");
  session.reps ??= session.plan.items.map(() => []);
  session.curReps ??= session.plan.items.map((it) => startReps(it.ex));
}
// starting weight for an exercise: the suggestion, else the last weight you used (null if never done)
function startWeight(ex) {
  const sug = suggestFor(ex, session.unit);
  if (sug?.w != null) return sug.w;
  const last = lastLog(ex.name);
  return last ? [...last.sets].reverse().find((x) => x != null) ?? null : null;
}
function startReps(ex) {
  if (isTimed(ex.reps)) return "";
  const sug = suggestFor(ex, session.unit);
  if (sug?.reps != null) return sug.reps;
  const last = lastLog(ex.name);
  const r = last?.reps ? [...last.reps].reverse().find((x) => x != null) : null;
  return r ?? firstNum(ex.reps) ?? "";
}

function enterActive() {
  show("active"); renderActive(); requestWakeLock(); scheduleRestAlert(); renderNotifyOffer();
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
  $("activeReps").textContent = isTimed(it.ex.reps) ? `${it.ex.reps} hold` : `${it.ex.reps} reps`;
  const ws = session.weights[idx], rs = session.reps[idx];
  const timed = isTimed(it.ex.reps);
  $("setDots").innerHTML = Array.from({ length: it.sets }, (_, i) => {
    const done = i < setsDone[idx];
    const label = done ? setStr(ws[i] ?? (rs[i] == null ? "BW" : null), rs[i]) : "";
    return `<button class="set-dot" data-set="${i}" ${done ? "" : "disabled"} aria-label="Set ${i + 1}${done ? `, ${label}` : ""}">
      <span class="${done ? "done" : i === setsDone[idx] ? "current" : ""}">${i + 1}</span><small>${label}</small></button>`;
  }).join("");
  const input = $("weightInput");
  if (document.activeElement !== input) input.value = session.curWeight[idx];
  input.placeholder = it.ex.equip === "body" ? "BW" : "0";
  $("repsBlock").classList.toggle("hidden", timed);
  const rInput = $("repsInput");
  if (document.activeElement !== rInput) rInput.value = session.curReps[idx];
  $("unitBtn").textContent = session.unit;
  const st = stepFor(session.unit);
  $("wMinus").textContent = `−${st}`; $("wPlus").textContent = `+${st}`;
  const last = lastLog(it.ex.name);
  $("lastTime").innerHTML = last
    ? `Last time (${new Date(last.date).toLocaleDateString([], { month: "short", day: "numeric" })}): <strong>${fmtSets(last)}</strong>`
    : (it.ex.equip === "body" ? "Leave blank for bodyweight, or enter added weight." : "");
  const sug = suggestFor(it.ex, session.unit);
  $("suggestion").className = `suggest ${sug ? sug.kind : "hidden"}`;
  $("suggestion").innerHTML = sug ? `<span class="sg-ico" aria-hidden="true">${{ up: "↑", same: "→", down: "↓" }[sug.kind]}</span><span>${sug.text}</span>` : "";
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
    if (left <= 0) {
      const alreadyNotified = session.restNotified;
      session.restEndsAt = null; session.restNotified = false; saveSession(); panel.classList.add("hidden");
      if (!alreadyNotified) alertRestOver();
      return;
    }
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
    session.reps[idx][setsDone[idx]] = isTimed(it.ex.reps) ? null : parseR(session.curReps[idx]);
    session.prShown ??= [];
    if (!session.prShown[idx] && setIsPr(it.ex.name, session.unit, session.weights[idx][setsDone[idx]], session.reps[idx][setsDone[idx]])) {
      session.prShown[idx] = true;
      showToast(`🏆 New PR! <span>${esc(it.ex.name)}</span>`);
      try { navigator.vibrate?.([80, 60, 80]); } catch {}
    }
    setsDone[idx]++;
    const anyLeft = nextIncomplete() !== -1 || setsDone[idx] < it.sets;
    if (anyLeft) { session.restEndsAt = Date.now() + it.rest * 1000; session.restNotified = false; }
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
$("repsInput").addEventListener("input", (e) => { session.curReps[session.idx] = e.target.value; saveSession(); });
$("repsInput").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
function bumpReps(dir) {
  const cur = parseR(session.curReps[session.idx]) ?? 0;
  session.curReps[session.idx] = Math.max(0, cur + dir);
  saveSession(); renderActive();
}
$("rMinus").addEventListener("click", () => bumpReps(-1));
$("rPlus").addEventListener("click", () => bumpReps(1));
$("wMinus").addEventListener("click", () => bump(-1));
$("wPlus").addEventListener("click", () => bump(1));
$("unitBtn").addEventListener("click", () => {
  session.unit = settings.unit = session.unit === "lb" ? "kg" : "lb";
  store.set("settings", settings); saveSession(); renderActive();
});
$("setDots").addEventListener("click", (e) => {
  const b = e.target.closest("[data-set]"); if (!b || b.disabled) return;
  const i = +b.dataset.set, k = session.idx;
  const w = session.weights[k][i], r = session.reps[k][i];
  if (isTimed(session.plan.items[k].ex.reps)) {
    const v = prompt(`Weight for set ${i + 1} (${session.unit}). Leave blank for bodyweight.`, w ?? "");
    if (v === null) return;
    session.weights[k][i] = parseW(v);
  } else {
    const v = prompt(`Set ${i + 1}: weight x reps (e.g. 135 x 8). Leave the weight blank for bodyweight.`, `${w ?? ""} x ${r ?? ""}`);
    if (v === null) return;
    const parts = v.split(/[x×*]/i);
    session.weights[k][i] = parseW(parts[0]);
    if (parts.length > 1) session.reps[k][i] = parseR(parts[1]);
  }
  saveSession(); renderActive();
});
// ---------- form demo sheet ----------
let stopDemo = () => {};
let formReturnFocus = null;
function openForm(ex) {
  formReturnFocus = document.activeElement;
  $("formGroup").textContent = groupLabel(ex.group);
  $("formTitle").textContent = ex.name;
  $("formCue").textContent = ex.cue;
  $("formTarget").textContent = isTimed(ex.reps) ? `Target: ${ex.reps} hold` : `Target: ${ex.reps} reps`;
  $("formVideo").href = `https://www.youtube.com/results?search_query=${encodeURIComponent(ex.name + " proper form")}`;
  $("formSheet").classList.remove("hidden");
  if (ex.base) $("formCue").textContent = `${ex.cue} (Demo shows ${ex.base}, the closest standard move.)`;
  formEx = ex; showDemo();
  $("formClose").focus();
}
// 3D figure where there is one (loads on first use), stick-figure diagram otherwise or while it loads
let formEx = null, demoToken = 0;
const model3dFor = (ex) => MODELS_3D[ex.name] || (ex.base && MODELS_3D[ex.base]) || null;
function showDemo() {
  const ex = formEx, token = ++demoToken, spec = model3dFor(ex);
  const use3d = !!spec && settings.demoView !== "diagram";
  $("formView").classList.toggle("hidden", !spec);
  $("formView").innerHTML = spec ? [["3d", "3D model"], ["diagram", "Diagram"]].map(([id, label]) =>
    `<button class="chip" role="radio" aria-checked="${(id === "3d") === use3d}" data-view="${id}">${label}</button>`).join("") : "";
  $("formLegend").classList.add("hidden");
  $("formAnim").classList.remove("loading3d");
  stopDemo(); stopDemo = playDemo($("formAnim"), ex.base || ex.name);
  if (!use3d) return;
  $("formAnim").classList.add("loading3d");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  import("./model3d.js")
    .then((m) => m.play($("formAnim"), spec, { still, alive: () => token === demoToken }))
    .then((h) => {
      if (!h) return;
      if (token !== demoToken) { h.stop(); return; }
      stopDemo(); stopDemo = () => h.stop();
      $("formLegend").classList.remove("hidden");
      $("formPlay").classList.toggle("hidden", !still);
      $("formPlay").onclick = () => { h.play(); $("formPlay").classList.add("hidden"); };
    })
    .catch(() => {})   // no WebGL or offline before first load: the diagram stays
    .finally(() => { if (token === demoToken) $("formAnim").classList.remove("loading3d"); });
}
$("formView").addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]"); if (!b) return;
  settings.demoView = b.dataset.view; store.set("settings", settings); showDemo();
});
function closeForm() {
  demoToken++;
  stopDemo(); stopDemo = () => {};
  $("formSheet").classList.add("hidden");
  formReturnFocus?.focus?.();
}
$("formBtn").addEventListener("click", () => openForm(session.plan.items[session.idx].ex));

// ---------- change exercise mid-workout ----------
const EQUIP_LABEL = { gym: "Machine / barbell", dumbbell: "Dumbbells", body: "Bodyweight" };
let changeReturnFocus = null;
// rough "same movement" score from the names: pulldown ~ pull-up, press ~ press, row ~ row
const stems = (n) => new Set(n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !["dumbbell", "barbell", "cable", "machine", "seated"].includes(w)).map((w) => w.slice(0, 4)));
const likeness = (a, b) => { const sb = stems(b.base || b.name); return [...stems(a.name)].filter((w) => sb.has(w)).length; };
// the same picker serves the plan screen's Swap (where = "plan") and the workout screen (where = "workout")
let changeCtx = { where: "workout", idx: 0 };
const ctxPlan = () => (changeCtx.where === "plan" ? plan : session.plan);
function openChange(ctx = changeCtx) {
  if ($("changeSheet").classList.contains("hidden")) changeReturnFocus = document.activeElement;
  changeCtx = ctx;
  const p = ctxPlan(), k = ctx.idx, it = p.items[k], done = ctx.where === "plan" ? 0 : session.setsDone[k];
  $("changeKicker").textContent = ctx.where === "plan" ? "Swap exercise" : "Change exercise";
  $("changeTitle").textContent = `Instead of ${it.ex.name}`;
  // finished sets: keep them under the old name, or move them over (always moved if the exercise is finished)
  const all = done >= it.sets;
  $("changeDone").classList.toggle("hidden", done === 0);
  $("moveDone").checked = all; $("moveDone").disabled = all;
  $("moveDoneText").textContent = all
    ? `Your ${plural(done, "finished set")} will be relabeled as the new exercise.`
    : `Also move my ${plural(done, "finished set")} to the new exercise (leave unticked to keep ${done === 1 ? "it" : "them"} as ${it.ex.name})`;
  $("customName").value = "";
  const inPlan = new Set(p.items.map((x) => x.ex.name));
  const mine = customExercises().filter((c) => c.group === it.ex.group && !inPlan.has(c.name));
  $("customList").innerHTML = mine.length ? `<h3 class="section-label">Your variations</h3><div class="alt-list">${mine.map((c) => `
    <div class="alt-row"><button class="alt" data-pick="${encodeURIComponent(c.name)}"><span>${esc(c.name)}</span><small>like ${esc(c.base)}</small></button>
    <button class="ghost small alt-del" data-del="${encodeURIComponent(c.name)}" aria-label="Remove ${esc(c.name)} from this list">✕</button></div>`).join("")}</div>` : "";
  // same body part, same kind of move first (main lift for main lift), similar names next.
  // Planning: only the equipment you picked. Mid-workout: anything, since the gym may be busy.
  const allowed = ctx.where === "plan" ? EQUIP.find((e) => e.id === p.equip).allows : null;
  const alts = EXERCISES.filter((x) => x.group === it.ex.group && !inPlan.has(x.name) && (!allowed || allowed.includes(x.equip)))
    .sort((a, b) => (a.type !== it.ex.type) - (b.type !== it.ex.type) || likeness(b, it.ex) - likeness(a, it.ex) || (a.equip !== it.ex.equip) - (b.equip !== it.ex.equip));
  $("altList").innerHTML = alts.map((x) => `<button class="alt" data-pick="${encodeURIComponent(x.name)}"><span>${esc(x.name)}</span>
    <small>${EQUIP_LABEL[x.equip]} · ${x.type === "compound" ? "main lift" : "accessory"}${lastLog(x.name) ? " · done before" : ""}</small></button>`).join("")
    || `<p class="muted">No other exercises for this body part.</p>`;
  $("changeSheet").classList.remove("hidden");
  $("changeClose").focus();
}
function closeChange() { $("changeSheet").classList.add("hidden"); changeReturnFocus?.focus?.(); }
function changeExercise(ex) {
  if (changeCtx.where === "plan") {
    plan.items[changeCtx.idx] = { ex, ...setScheme(ex, plan.time) };
    closeChange(); renderPlan();
    return;
  }
  const k = session.idx, it = session.plan.items[k], done = session.setsDone[k];
  const carryW = session.curWeight[k];
  const fresh = { ex, sets: it.sets, rest: setScheme(ex, session.plan.time).rest };
  const w0 = startWeight(ex);
  const curW = w0 ?? (ex.equip === it.ex.equip ? carryW : "");   // never done: start from what you had typed
  const arrays = ["weights", "reps", "curWeight", "curReps", "setsDone"];
  session.prShown ??= [];
  if (done === 0 || $("moveDone").checked) {
    // replace in place (finished sets, if any, come along)
    session.plan.items[k] = fresh;
    if (done === 0) { session.weights[k] = []; session.reps[k] = []; }
    session.curWeight[k] = curW; session.curReps[k] = startReps(ex); session.prShown[k] = false;
  } else {
    // keep the finished sets under the old exercise, the new one gets the sets that are left
    fresh.sets = it.sets - done; it.sets = done;
    session.plan.items.splice(k + 1, 0, fresh);
    const init = { weights: [], reps: [], curWeight: curW, curReps: startReps(ex), setsDone: 0 };
    for (const a of arrays) session[a].splice(k + 1, 0, init[a]);
    session.prShown.splice(k + 1, 0, false);
    session.idx = k + 1;
  }
  saveSession(); closeChange(); renderActive();
  showToast(`⇄ Switched to <span>${esc(ex.name)}</span>`);
}
$("changeBtn").addEventListener("click", () => openChange({ where: "workout", idx: session.idx }));
$("changeClose").addEventListener("click", closeChange);
$("changeSheet").addEventListener("click", (e) => {
  if (e.target.id === "changeSheet") return closeChange();
  const del = e.target.closest("[data-del]");
  if (del) {
    const n = decodeURIComponent(del.dataset.del);
    store.set("customExercises", customExercises().filter((c) => c.name !== n));
    return openChange();
  }
  const b = e.target.closest("[data-pick]"); if (!b) return;
  const ex = findExercise(decodeURIComponent(b.dataset.pick));
  if (ex) changeExercise(ex);
});
$("customForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("customName").value.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) { $("customName").focus(); return; }
  const cur = ctxPlan().items[changeCtx.idx].ex;
  const all = [...EXERCISES, ...customExercises()];
  let ex = all.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!ex) {
    // a variation of the current move: same body part, rep target and form tips, its own progress
    ex = { name, group: cur.group, equip: cur.equip, type: cur.type, reps: cur.reps, cue: cur.cue, base: cur.base || cur.name };
    store.set("customExercises", [ex, ...customExercises()].slice(0, 100));
  }
  if (ex.name === cur.name) { closeChange(); return; }
  changeExercise(ex);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("changeSheet").classList.contains("hidden")) closeChange(); });
$("formClose").addEventListener("click", closeForm);
$("formSheet").addEventListener("click", (e) => { if (e.target.id === "formSheet") closeForm(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("formSheet").classList.contains("hidden")) closeForm(); });

$("prevBtn").addEventListener("click", () => { session.idx = Math.max(0, session.idx - 1); saveSession(); renderActive(); });
$("nextBtn").addEventListener("click", () => { session.idx = Math.min(session.plan.items.length - 1, session.idx + 1); saveSession(); renderActive(); });
$("restSkip").addEventListener("click", () => { session.restEndsAt = null; saveSession(); tick(); });
$("restPlus").addEventListener("click", () => { if (session.restEndsAt) session.restEndsAt += 15000; saveSession(); tick(); });
$("restMinus").addEventListener("click", () => { if (session.restEndsAt) session.restEndsAt -= 15000; saveSession(); tick(); });
$("endBtn").addEventListener("click", () => { if (confirm("End this workout? Progress so far will be saved to history.")) finishSession(); });

function finishSession() {
  clearInterval(ticker); releaseWakeLock(); clearTimeout(restTimer); closeRestNotifications();
  const { plan: p, setsDone, startedAt } = session;
  const mins = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
  const sets = setsDone.reduce((s, x) => s + x, 0);
  const exercises = p.items.map((it, i) => ({ name: it.ex.name, unit: session.unit,
      sets: Array.from({ length: setsDone[i] }, (_, k) => session.weights[i][k] ?? null),
      reps: Array.from({ length: setsDone[i] }, (_, k) => session.reps[i][k] ?? null) }))
    .filter((e) => e.sets.length > 0);
  const hist = store.get("history", []);
  if (sets === 0) {   // ended before logging anything: nothing to save
    store.del("session"); session = null;
    $("doneStats").textContent = "No sets logged, so nothing was saved.";
    $("doneSync").textContent = "";
    renderDone([], null);
    show("done");
    return;
  }
  const prs = exercises.map((e) => prFor(e, hist)).filter(Boolean);
  const entry = { date: Date.now(), mins, sets, groups: settings.groups.includes("full") ? ["full"] : p.groups, exercises };
  if (prs.length) entry.prs = prs;
  hist.unshift(entry);
  store.set("history", hist.slice(0, MAX_HISTORY));
  store.del("session"); session = null;
  $("doneStats").textContent = `${mins} min · ${plural(sets, "set")} · ${plural(exercises.length, "exercise")}`;
  renderDone(prs, streakInfo(hist));
  show("done");
  document.dispatchEvent(new Event("history-changed"));
  document.dispatchEvent(new Event("workout-finished"));
}
function renderDone(prs, streak) {
  $("doneEmoji").textContent = prs.length ? "🏆" : "💪";
  $("doneEmoji").classList.toggle("trophy", prs.length > 0);
  $("doneTitle").textContent = prs.length ? (prs.length > 1 ? `${prs.length} new personal records!` : "New personal record!") : "Workout complete";
  $("donePrs").innerHTML = prs.map((p) => `<li><span class="pr-name">${esc(p.name)}</span><span>${prText(p)}</span></li>`).join("");
  $("donePrs").classList.toggle("hidden", !prs.length);
  const txt = streak ? streakLineText(streak) : "";
  $("doneStreak").textContent = txt;
  $("doneStreak").classList.toggle("hidden", !txt);
}
$("againBtn").addEventListener("click", () => { renderSetup(); show("setup"); });
$("startBtn").addEventListener("click", () => { unlockAudio(); document.dispatchEvent(new Event("workout-start")); startSession(); });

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

// ---------- rest alert when the screen is off / app is in the background ----------
// Timers keep running for a few minutes after the screen locks, which covers a rest period.
// When rest ends and the app isn't on screen, show a notification (vibrates even when locked).
let restTimer = null;
const canNotify = () => "Notification" in window && "serviceWorker" in navigator;
function scheduleRestAlert() {
  clearTimeout(restTimer);
  if (!session?.restEndsAt || session.restNotified) return;
  restTimer = setTimeout(onRestTimer, Math.max(0, session.restEndsAt - Date.now()));
}
function onRestTimer() {
  if (!session?.restEndsAt) return;
  if (document.visibilityState === "hidden" && canNotify() && Notification.permission === "granted") {
    session.restNotified = true; store.set("session", session);
    navigator.vibrate?.([300, 120, 300]);
    const { plan: p, idx, setsDone } = session, it = p.items[idx];
    const next = setsDone[idx] < it.sets ? `${it.ex.name}: set ${setsDone[idx] + 1} of ${it.sets}` : it.ex.name;
    const w = parseW(session.curWeight[idx]), r = parseR(session.curReps[idx]);
    const load = w != null ? ` · ${w} ${session.unit}${r != null ? ` × ${r}` : ""}` : r != null ? ` · ${r} reps` : "";
    navigator.serviceWorker.ready.then((reg) => reg.showNotification("Rest over. Time to lift! 💪", {
      body: next + load, tag: "rest", renotify: true, icon: "icons/icon-192.png", badge: "icons/icon-192.png",
      vibrate: [300, 120, 300, 120, 300], data: { url: "./" },
    })).catch(() => {});
  } else tick();
}
function closeRestNotifications() {
  if (!canNotify()) return;
  navigator.serviceWorker.getRegistration?.().then((reg) => reg?.getNotifications({ tag: "rest" }))
    .then((ns) => ns?.forEach((n) => n.close())).catch(() => {});
}
function renderNotifyOffer() {
  const show = canNotify() && Notification.permission === "default" && !settings.notifyAsked;
  $("notifyBtn").classList.toggle("hidden", !show);
}
$("notifyBtn").addEventListener("click", async () => {
  settings.notifyAsked = true; store.set("settings", settings);
  try { await Notification.requestPermission(); } catch {}
  renderNotifyOffer();
});

// ---------- keep screen awake during a workout ----------
async function requestWakeLock() { try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} }
function releaseWakeLock() { try { wakeLock?.release(); } catch {} wakeLock = null; }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { closeRestNotifications(); if (session) { requestWakeLock(); tick(); } }
});

// ---------- history ----------
function renderHistory() {
  renderBackupStatus();
  if (typeof renderDriveCard === "function") renderDriveCard();
  const hist = store.get("history", []);
  $("historyList").innerHTML = hist.length ? hist.map((h) => `
    <li><div class="when">${new Date(h.date).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
    <div><strong>${h.groups.map(groupLabel).join(" + ")}</strong> · ${h.mins} min · ${h.sets} sets${h.prs?.length ? ` <span class="pr-badge">🏆 ${h.prs.length} PR${h.prs.length > 1 ? "s" : ""}</span>` : ""}</div>
    ${histExercises(h).map((e) => {
      const pr = h.prs?.some((p) => p.name === e.name) ? `<span class="pr-mark" title="Personal record">🏆</span> ` : "";
      return hasData(e)
        ? `<button class="hist-ex link" data-ex="${encodeURIComponent(e.name)}"><span>${pr}${esc(e.name)}</span><span>${fmtSets(e)}</span></button>`
        : `<div class="hist-ex"><span>${pr}${esc(e.name)}</span><span>${fmtSets(e)}</span></div>`;
    }).join("")}</li>`).join("")
    : `<li class="muted">No workouts yet. Go lift something!</li>`;
}
// side screens (history / progress) return to whatever main screen you came from
const SIDE = ["history", "progress", "progressDetail"];
let returnTo = "setup";
let detailFrom = "progress";
const currentScreen = () => document.querySelector(".screen:not(.hidden)")?.id;
function openSide(id) {
  const cur = currentScreen();
  if (!SIDE.includes(cur)) returnTo = cur || "setup";
  if (id === "history") renderHistory();
  if (id === "progress") { if (!SIDE.includes(cur)) { calMonth = null; calSel = null; } renderProgressList(); }
  show(id);
}
$("historyBtn").addEventListener("click", () => openSide("history"));
$("progressBtn").addEventListener("click", () => openSide("progress"));
$("historyBack").addEventListener("click", () => show(returnTo));
$("progressBack").addEventListener("click", () => show(returnTo));
$("detailBack").addEventListener("click", () => { if (detailFrom === "history") renderHistory(); else renderProgressList(); show(detailFrom); });
$("historyList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ex]"); if (!b) return;
  detailFrom = "history"; openDetail(decodeURIComponent(b.dataset.ex));
});
$("progressList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ex]"); if (!b) return;
  detailFrom = "progress"; openDetail(decodeURIComponent(b.dataset.ex));
});

// ---------- progress ----------
const KG_PER_LB = 0.45359237;
const roundHalf = (n) => Math.round(n * 2) / 2;
const convert = (w, from, to) => (from === to ? w : roundHalf(to === "kg" ? w * KG_PER_LB : w / KG_PER_LB));
const shortDate = (t) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// what can be charted. Weighted lifts: top weight / estimated 1-rep max. Bodyweight: reps.
const METRICS = {
  top:   { label: "Top weight", title: "Heaviest set per workout", col: "Top" },
  e1rm:  { label: "Est. 1-rep max", title: "Estimated 1-rep max (Epley) per workout", col: "Est. 1RM" },
  best:  { label: "Best set", title: "Most reps in one set per workout", col: "Best" },
  total: { label: "Total reps", title: "Total reps per workout", col: "Total" },
};
let detailMetric = null;
const epley = (w, r) => (r <= 1 ? w : w * (1 + r / 30));

// chronological points for one exercise, weights in the user's current unit
function seriesFor(name) {
  const unit = settings.unit;
  const pts = [];
  for (const h of store.get("history", [])) {
    for (const e of histExercises(h)) {
      if (e.name !== name || !hasData(e)) continue;
      const reps = e.reps || [];
      const sets = e.sets.map((w, i) => ({ w: w == null ? null : convert(w, e.unit, unit), r: reps[i] ?? null }));
      const ws = sets.filter((s) => s.w != null), rs = sets.filter((s) => s.r != null);
      const e1 = sets.filter((s) => s.w != null && s.r != null && s.r > 0).map((s) => epley(s.w, s.r));
      pts.push({
        date: h.date, sets,
        top: ws.length ? Math.max(...ws.map((s) => s.w)) : null,
        e1rm: e1.length ? roundHalf(Math.max(...e1)) : null,
        best: rs.length ? Math.max(...rs.map((s) => s.r)) : null,
        total: rs.length ? rs.reduce((t, s) => t + s.r, 0) : null,
      });
    }
  }
  return pts.sort((a, b) => a.date - b.date);
}
function metricsFor(pts) {
  const has = (k) => pts.some((p) => p[k] != null);
  return has("top") ? ["top", ...(has("e1rm") ? ["e1rm"] : [])] : ["best", "total"].filter(has);
}
const metricUnit = (k) => (k === "top" || k === "e1rm" ? settings.unit : "reps");
const setsText = (p) => {
  const anyW = p.sets.some((s) => s.w != null);
  return p.sets.map((s) => setStr(s.w == null && anyW && s.r == null ? "BW" : s.w, s.r, !anyW)).join(" · ");
};

function loggedExercises() {
  const seen = new Map(); // name -> last date
  for (const h of store.get("history", []))
    for (const e of histExercises(h))
      if (hasData(e) && !seen.has(e.name)) seen.set(e.name, h.date);
  return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

function deltaHtml(d, u) {
  if (!d) return `<small>no change</small>`;
  return `<small class="${d > 0 ? "up" : "down"}">${d > 0 ? "▲ +" : "▼ "}${roundHalf(d)} ${u}</small>`;
}

// ---------- training calendar ----------
let calMonth = null;   // first day of the month being shown
let calSel = null;     // selected day (start-of-day timestamp)
const monthStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
function renderStreakStats() {
  const s = streakInfo();
  $("streakStats").innerHTML = `
    <div class="stat"><div class="k">Streak</div><div class="v">${s.current} <small>wk${s.current === 1 ? "" : "s"}</small></div><div class="sub">best ${s.best}</div></div>
    <div class="stat"><div class="k">This week</div><div class="v">${s.thisWeek}</div><div class="sub">workout${s.thisWeek === 1 ? "" : "s"}</div></div>
    <div class="stat"><div class="k">Total</div><div class="v">${s.total}</div><div class="sub">workout${s.total === 1 ? "" : "s"}</div></div>`;
}
function renderCalendar() {
  const hist = store.get("history", []);
  const thisMonth = monthStart(Date.now());
  calMonth ??= thisMonth;
  const first = new Date(calMonth), y = first.getFullYear(), m = first.getMonth();
  const days = new Date(y, m + 1, 0).getDate(), lead = (first.getDay() + 6) % 7;
  const byDay = new Map();
  for (const h of hist) { const k = dayStart(h.date).getTime(); byDay.set(k, [...(byDay.get(k) || []), h]); }
  const today = dayStart(Date.now()).getTime();
  const monthCount = hist.filter((h) => monthStart(h.date) === calMonth).length;
  $("calTitle").innerHTML = `${first.toLocaleDateString([], { month: "long", year: "numeric" })}<small>${plural(monthCount, "workout")}</small>`;
  $("calNext").disabled = calMonth >= thisMonth;
  $("calPrev").disabled = !hist.length || calMonth <= monthStart(Math.min(...hist.map((h) => h.date)));
  let html = "<span></span>".repeat(lead);
  for (let d = 1; d <= days; d++) {
    const t = new Date(y, m, d).getTime(), list = byDay.get(t);
    const cls = ["cal-cell", list ? "on" : "", t === today ? "today" : "", t === calSel ? "sel" : ""].filter(Boolean).join(" ");
    const label = new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + (list ? `: ${plural(list.length, "workout")}` : "");
    html += list
      ? `<button class="${cls}" data-day="${t}" aria-label="${label}" aria-pressed="${t === calSel}">${d}</button>`
      : `<span class="${cls}" aria-label="${label}">${d}</span>`;
  }
  $("calGrid").innerHTML = html;
  const sel = calSel != null && monthStart(calSel) === calMonth ? byDay.get(calSel) : null;
  $("calDay").innerHTML = sel ? sel.map((h) => `
    <div class="cal-entry"><div><strong>${h.groups.map(groupLabel).join(" + ")}</strong>
      <span class="muted">· ${new Date(h.date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ${h.mins} min · ${plural(h.sets, "set")}</span></div>
      ${h.prs?.length ? `<div class="pr-badge">🏆 ${h.prs.map((p) => esc(p.name)).join(", ")}</div>` : ""}</div>`).join("")
    : `<p class="muted tiny-note">${hist.length ? "Tap a highlighted day to see that workout." : "Your training days will show up here."}</p>`;
}
$("calPrev").addEventListener("click", () => { const d = new Date(calMonth); calMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); renderCalendar(); });
$("calNext").addEventListener("click", () => { const d = new Date(calMonth); calMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); renderCalendar(); });
$("calGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-day]"); if (!b) return;
  calSel = calSel === +b.dataset.day ? null : +b.dataset.day; renderCalendar();
});

function renderProgressList() {
  renderStreakStats(); renderCalendar();
  const names = loggedExercises();
  $("progressList").innerHTML = names.length ? names.map((n) => {
    const all = seriesFor(n), k = metricsFor(all)[0];
    const s = all.filter((p) => p[k] != null), last = s[s.length - 1], u = metricUnit(k);
    const lastAll = all[all.length - 1];
    return `<li><button data-ex="${encodeURIComponent(n)}">
      <div class="pl-body"><div class="pl-name">${esc(n)}</div>
        <div class="pl-meta">${all.length} workout${all.length > 1 ? "s" : ""} · last ${shortDate(lastAll.date)}</div></div>
      <div class="pl-val">${last ? `${last[k]} ${u}` : ""}${s.length > 1 ? deltaHtml(last[k] - s[0][k], u) : ""}</div>
      <span class="chev" aria-hidden="true">›</span></button></li>`;
  }).join("") : `<li class="muted">Log weights or reps during a workout and your lifts will show up here.</li>`;
}

function openDetail(name, metric) {
  const all = seriesFor(name), avail = metricsFor(all);
  if (!all.length || !avail.length) return;
  detailMetric = avail.includes(metric) ? metric : avail[0];
  const k = detailMetric, u = metricUnit(k), s = all.filter((p) => p[k] != null);
  $("detailName").textContent = name;
  $("metricToggle").classList.toggle("hidden", avail.length < 2);
  $("metricToggle").innerHTML = avail.map((m) =>
    `<button class="chip" role="radio" aria-checked="${m === k}" data-metric="${m}">${METRICS[m].label}</button>`).join("");
  $("chartTitle").textContent = METRICS[k].title;
  $("tableMetric").textContent = METRICS[k].col;
  const best = Math.max(...s.map((p) => p[k]));
  const last = s[s.length - 1], chg = s.length > 1 ? roundHalf(last[k] - s[0][k]) : null;
  $("detailStats").innerHTML = `
    <div class="stat"><div class="k">Best</div><div class="v">${best} <small>${u}</small></div></div>
    <div class="stat"><div class="k">Latest</div><div class="v">${last[k]} <small>${u}</small></div></div>
    <div class="stat"><div class="k">Change</div><div class="v">${chg == null ? "–" : `${chg >= 0 ? "+" : ""}${chg}`} <small>${u}</small></div></div>`;
  $("detailTable").innerHTML = all.slice().reverse().map((p) =>
    `<tr><td>${shortDate(p.date)}</td><td>${setsText(p)}</td><td>${p[k] ?? "–"}</td></tr>`).join("");
  if (currentScreen() !== "progressDetail") show("progressDetail");
  drawChart(s, k);
}
$("metricToggle").addEventListener("click", (e) => {
  const b = e.target.closest("[data-metric]"); if (!b) return;
  openDetail($("detailName").textContent, b.dataset.metric);
});

// "nice" axis ticks
function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 5; max += 5; }
  const raw = (max - min) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => st >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function drawChart(pts, k = "top") {
  const u = metricUnit(k);
  const el = $("chart"), tip = $("chartTip");
  tip.classList.add("hidden");
  if (pts.length < 2) {
    el.innerHTML = `<div class="chart-empty">Log this in one more workout to see a trend.</div>`;
    return;
  }
  const W = el.clientWidth || 320, H = 230, m = { t: 30, r: 18, b: 26, l: 40 };
  el.dataset.w = W;
  const ticks = niceTicks(Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k])));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const t0 = pts[0].date, t1 = pts[pts.length - 1].date;
  const x = (t) => m.l + ((t - t0) / (t1 - t0 || 1)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const best = Math.max(...pts.map((p) => p[k]));
  const bestIdx = pts.findIndex((p) => p[k] === best);
  const lastIdx = pts.length - 1;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const area = `${path}L${x(t1).toFixed(1)},${H - m.b}L${x(t0).toFixed(1)},${H - m.b}Z`;
  // x labels: first, last, and a middle one if there's room
  const xl = [0, lastIdx];
  if (pts.length > 2 && W > 300) xl.splice(1, 0, Math.round(lastIdx / 2));
  const xLabels = [...new Set(xl)].map((i, k, arr) =>
    `<text class="axis" x="${x(pts[i].date)}" y="${H - 6}" text-anchor="${k === 0 ? "start" : k === arr.length - 1 ? "end" : "middle"}">${shortDate(pts[i].date)}</text>`).join("");
  // direct labels only on best and latest
  const lblIdx = [...new Set([bestIdx, lastIdx])];
  const labels = lblIdx.map((i) => {
    const px = x(pts[i].date), py = y(pts[i][k]);
    const anchor = px > W - 40 ? "end" : px < m.l + 30 ? "start" : "middle";
    // if the line comes down into this point, put the label underneath so it doesn't sit on the line
    const below = i > 0 && i !== bestIdx && pts[i - 1][k] > pts[i][k];
    return `<text class="lbl" x="${px}" y="${below ? py + 20 : py - 10}" text-anchor="${anchor}">${pts[i][k]}${i === bestIdx ? " ★" : ""}</text>`;
  }).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${METRICS[k].label} over ${pts.length} workouts, from ${pts[0][k]} to ${pts[lastIdx][k]} ${u}. Best ${best}.">
    ${ticks.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
    ${xLabels}
    <path class="area" d="${area}"/>
    <path class="line" d="${path}"/>
    ${pts.map((p) => `<circle class="dot" cx="${x(p.date)}" cy="${y(p[k])}" r="4"/>`).join("")}
    ${labels}
    <line id="cross" class="cross hidden" y1="${m.t}" y2="${H - m.b}"/>
    <circle id="hot" class="hot hidden" r="6"/>
    <rect id="hit" x="${m.l - 10}" y="0" width="${W - m.l - m.r + 20}" height="${H}" fill="transparent"/>
  </svg>`;

  // tooltip: nearest workout to the finger/cursor
  const svg = el.querySelector("svg"), cross = svg.querySelector("#cross"), hot = svg.querySelector("#hot");
  const pick = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let bi = 0; pts.forEach((p, i) => { if (Math.abs(x(p.date) - px) < Math.abs(x(pts[bi].date) - px)) bi = i; });
    const p = pts[bi], cx = x(p.date), cy = y(p[k]);
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.classList.remove("hidden");
    hot.setAttribute("cx", cx); hot.setAttribute("cy", cy); hot.classList.remove("hidden");
    tip.innerHTML = `<div class="tt-date">${new Date(p.date).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</div>
      <div class="tt-val">${p[k]} ${u}${bi === bestIdx ? " · best" : ""}</div><div class="tt-date">${setsText(p)}</div>`;
    tip.classList.remove("hidden");
    const left = (cx / W) * r.width + 10; // card has 10px padding
    const half = tip.offsetWidth / 2, cardW = el.parentElement.clientWidth;
    tip.style.left = `${Math.min(cardW - half - 4, Math.max(half + 4, left))}px`;
  };
  const clear = () => { cross.classList.add("hidden"); hot.classList.add("hidden"); tip.classList.add("hidden"); };
  svg.addEventListener("pointerdown", pick);
  svg.addEventListener("pointermove", pick);
  svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") clear(); });
}
// redraw only when the width actually changes (mobile browsers fire resize when the address bar hides)
window.addEventListener("resize", () => {
  const el = $("chart");
  if (currentScreen() === "progressDetail" && +el.dataset.w !== el.clientWidth) openDetail($("detailName").textContent, detailMetric);
});
$("clearHistory").addEventListener("click", () => {
  const synced = typeof drive !== "undefined" && drive.state().connected;
  const msg = synced
    ? "Delete all workout history from this phone AND from Google Drive? Save a backup first if you might want it back."
    : "Delete all workout history from this phone? Save a backup first if you might want it back.";
  if (!confirm(msg)) return;
  // remember what was deleted so a Drive sync doesn't bring it back
  store.set("deleted", [...new Set([...store.get("deleted", []), ...store.get("history", []).map((h) => h.date)])]);
  store.del("history"); renderHistory();
  document.dispatchEvent(new Event("history-changed"));
  if (synced) syncFromTap();
});

// ---------- backup & restore ----------
// A backup is a JSON file with your whole history. Restoring merges it in (never deletes anything).
function backupFile() {
  const data = { app: "gym-picker", version: 1, exportedAt: new Date().toISOString(),
    unit: settings.unit, history: store.get("history", []) };
  const day = new Date().toISOString().slice(0, 10);
  return new File([JSON.stringify(data, null, 1)], `gym-picker-backup-${day}.json`, { type: "application/json" });
}
function markBackedUp() { store.set("lastBackup", { date: Date.now(), count: store.get("history", []).length }); renderBackupStatus(); }

function renderBackupStatus() {
  const n = store.get("history", []).length, last = store.get("lastBackup", null);
  const el = $("backupStatus");
  const ds = typeof drive !== "undefined" && driveEnabled ? drive.state() : {};
  if (ds.connected && ds.lastSync) {
    el.innerHTML = `Your workouts are synced to Google Drive. You can also save a backup file to keep yourself.`;
  } else if (!last) {
    el.innerHTML = n ? `<span class="warn">Not backed up yet.</span> ${n} workout${n > 1 ? "s" : ""} are only on this phone.` : "Nothing to back up yet.";
  } else {
    const days = Math.floor((Date.now() - last.date) / 86400000);
    const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
    const newer = n - last.count;
    el.innerHTML = `Last backup ${when}.` + (newer > 0 ? ` <span class="warn">${newer} new workout${newer > 1 ? "s" : ""} since then.</span>` : "");
  }
  $("backupSave").disabled = $("backupShare").disabled = n === 0;
  const probe = new File(["{}"], "x.json", { type: "application/json" });
  $("backupShare").classList.toggle("hidden", !(navigator.canShare && navigator.canShare({ files: [probe] })));
}

$("backupSave").addEventListener("click", () => {
  const file = backupFile(), url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  markBackedUp();
});
$("backupShare").addEventListener("click", async () => {
  const file = backupFile();
  try { await navigator.share({ files: [file], title: "Gym Picker backup" }); markBackedUp(); }
  catch (err) { if (err.name !== "AbortError") alert("Couldn't share the file. Try \"Save backup\" instead."); }
});

$("backupRestore").addEventListener("click", () => $("restoreFile").click());
$("restoreFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  let incoming;
  try {
    const data = JSON.parse(await f.text());
    incoming = cleanHistory(Array.isArray(data) ? data : data.history);
  } catch { incoming = null; }
  if (!incoming || !incoming.length) { alert("That file doesn't look like a Gym Picker backup."); return; }
  const current = store.get("history", []);
  const have = new Set(current.map((h) => h.date));
  const fresh = incoming.filter((h) => !have.has(h.date));
  if (!fresh.length) { alert(incoming.length > 1 ? `All ${incoming.length} workouts in that backup are already on this phone.` : "That workout is already on this phone."); return; }
  if (!confirm(`Backup has ${incoming.length} workout${incoming.length > 1 ? "s" : ""}, ${fresh.length} of them new. Add the ${fresh.length} new workout${fresh.length > 1 ? "s" : ""} to this phone?`)) return;
  const merged = [...current, ...fresh].sort((a, b) => b.date - a.date).slice(0, MAX_HISTORY);
  store.set("history", merged);
  // restoring brings workouts back even if they'd been cleared before
  const restored = new Set(fresh.map((h) => h.date));
  store.set("deleted", store.get("deleted", []).filter((d) => !restored.has(d)));
  store.set("undeleted", [...new Set([...store.get("undeleted", []), ...restored])]); // tells Drive sync to forget these deletions
  renderHistory();
  document.dispatchEvent(new Event("history-changed"));
  if (typeof syncQuietly === "function") syncQuietly();
  alert(`Restored ${fresh.length} workout${fresh.length > 1 ? "s" : ""}.`);
});

// keep only well-formed entries from a backup file (it could be edited or from anywhere)
function cleanHistory(list) {
  if (!Array.isArray(list)) return null;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const nums = (a) => (Array.isArray(a) ? a.slice(0, 50).map(num) : []);
  return list.filter((h) => h && typeof h.date === "number" && Array.isArray(h.exercises)).map((h) => ({
    date: h.date,
    mins: num(h.mins) ?? 0,
    sets: num(h.sets) ?? 0,
    groups: Array.isArray(h.groups) ? h.groups.filter((g) => GROUPS.some((x) => x.id === g)) : [],
    exercises: h.exercises.slice(0, 50).map((e) => (typeof e === "string" ? { name: e, sets: [], unit: "lb" } : e))
      .filter((e) => e && typeof e.name === "string")
      .map((e) => ({ name: e.name.slice(0, 80), sets: nums(e.sets), reps: nums(e.reps), unit: e.unit === "kg" ? "kg" : "lb" })),
    ...cleanPrs(h.prs),
  }));
}
function cleanPrs(prs) {
  if (!Array.isArray(prs)) return {};
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const out = prs.filter((p) => p && typeof p.name === "string" && ["weight", "e1rm", "reps"].includes(p.kind) && num(p.value) != null && num(p.prev) != null)
    .slice(0, 50).map((p) => ({ name: p.name.slice(0, 80), kind: p.kind, value: p.value, prev: p.prev, unit: p.unit === "kg" ? "kg" : "lb",
      ...(p.kind === "e1rm" ? { w: num(p.w) ?? 0, r: num(p.r) ?? 0 } : {}) }));
  return out.length ? { prs: out } : {};
}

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
