"use strict";
// Form demos: animated stick figures, drawn in code (no image files, works offline).
//
// A pose describes a skeleton. Side view (default) faces right (+x). Angles are in degrees and
// describe the direction a body segment points: 0 = straight down, 90 = forward (right),
// 180 = straight up, -90 = backward (left). Segments: torso (hip→neck), upper arm, forearm,
// thigh, shin, foot. Instead of angles, a hand or foot can be pinned to a point and the elbow /
// knee is solved (2-bone IK); "eb"/"kb" (+1/-1) pick which way the joint bends.
// Keys ending in "2" are the far-side arm/leg (drawn faded); they default to the near side.
//
// Pose keys:
//   x, y        hip position            ank:[x,y] / toe:[x,y]  plant the near foot instead (hip is solved)
//   t           torso angle             hd  head tilt relative to torso
//   ua, fa      upper arm / forearm     armRel  arm angles are relative to the torso
//   hand:[x,y]  pin hand (absolute)     hr:[dx,dy]  relative to the shoulder
//   hrt:[a,f]   relative to shoulder along the torso (a) and toward the chest (f)
//   th, sh, ft  thigh / shin / foot     foot:[x,y]  pin foot (knee solved)
// Front view ("view: 'front'") mirrors left/right limbs; extra keys: tl (torso length scale),
// hl (head distance scale), ls/ss (thigh/shin scale), noLegs.

const FIG = { T: 50, N: 12, H: 8, UA: 28, FA: 27, TH: 36, SH: 36, FT: 11, SW: 13, HW: 8 };
const FLOOR = 164;
const rad = (a) => (a * Math.PI) / 180;
const V = (a) => [Math.sin(rad(a)), Math.cos(rad(a))];
const add = (p, v, s = 1) => [p[0] + v[0] * s, p[1] + v[1] * s];

function ik(root, target, a, b, bend) {
  let dx = target[0] - root[0], dy = target[1] - root[1];
  let d = Math.hypot(dx, dy) || 0.001;
  const dc = Math.min(Math.max(d, Math.abs(a - b) + 0.01), a + b - 0.01);
  const base = Math.atan2(dy, dx);
  const A = Math.acos(Math.min(1, Math.max(-1, (a * a + dc * dc - b * b) / (2 * a * dc))));
  const ang = base + (bend || 1) * A;
  const joint = [root[0] + a * Math.cos(ang), root[1] + a * Math.sin(ang)];
  const ex = target[0] - joint[0], ey = target[1] - joint[1], el = Math.hypot(ex, ey) || 1;
  return [joint, [joint[0] + (ex / el) * b, joint[1] + (ey / el) * b]];
}

const ARM_KEYS = ["ua", "fa", "hand", "hr", "hrt", "eb"];
const LEG_KEYS = ["th", "sh", "ft", "foot", "kb"];
const has = (p, keys) => keys.some((k) => p[k + "2"] !== undefined);

function solveSide(p) {
  let hip;
  const ft = p.ft ?? 90;
  if (p.toe || p.ank) {
    const ank = p.toe ? add(p.toe, V(ft), -FIG.FT) : p.ank;
    hip = add(add(ank, V(p.th), -FIG.TH), V(p.sh), -FIG.SH);
  } else hip = [p.x, p.y];
  const neck = add(hip, V(p.t), FIG.T);
  const head = add(neck, V(p.t + (p.hd || 0)), FIG.N);
  const J = { hip, neck, head, t: p.t };

  const arm = (s) => {
    const q = has(p, ARM_KEYS) && s ? s : "";
    let target = null;
    if (p["hand" + q]) target = p["hand" + q];
    else if (p["hr" + q]) target = add(neck, p["hr" + q]);
    else if (p["hrt" + q]) { const [a, f] = p["hrt" + q]; target = add(add(neck, V(p.t), a), V(p.t - 90), f); }
    if (target) return ik(neck, target, FIG.UA, FIG.FA, p["eb" + q] ?? 1);
    const off = p.armRel ? p.t - 180 : 0;
    const el = add(neck, V((p["ua" + q] ?? 0) + off), FIG.UA);
    return [el, add(el, V((p["fa" + q] ?? 0) + off), FIG.FA)];
  };
  const leg = (s) => {
    const q = has(p, LEG_KEYS) && s ? s : "";
    let knee, ank;
    if (p["foot" + q]) [knee, ank] = ik(hip, p["foot" + q], FIG.TH, FIG.SH, p["kb" + q] ?? 1);
    else { knee = add(hip, V(p["th" + q] ?? 0), FIG.TH); ank = add(knee, V(p["sh" + q] ?? 0), FIG.SH); }
    return [knee, ank, add(ank, V(p["ft" + q] ?? 90), FIG.FT)];
  };
  [J.elbow, J.hand] = arm("");
  [J.elbow2, J.hand2] = arm("2");
  [J.knee, J.ank, J.toe] = leg("");
  [J.knee2, J.ank2, J.toe2] = leg("2");
  J.sh = J.sh2 = neck;
  return J;
}

function solveFront(p) {
  const hip = [p.x, p.y], td = V(p.t ?? 180);
  const perp = [-td[1], td[0]];
  const neck = add(hip, td, FIG.T * (p.tl ?? 1));
  const head = add(add(neck, td, FIG.N * (p.hl ?? 1)), [0, p.hy || 0]);
  const shR = add(neck, perp, FIG.SW), shL = add(neck, perp, -FIG.SW);
  const hipR = add(hip, perp, FIG.HW), hipL = add(hip, perp, -FIG.HW);
  const J = { hip, neck, head, sh: shR, sh2: shL, hipR, hipL, front: true };
  const arm = (root, s, m) => {
    const q = has(p, ARM_KEYS) && s ? s : "";
    if (p["hand" + q]) return ik(root, p["hand" + q], FIG.UA, FIG.FA, (p["eb" + q] ?? 1) * m);
    const el = add(root, V((p["ua" + q] ?? 0) * m), FIG.UA);
    return [el, add(el, V((p["fa" + q] ?? 0) * m), FIG.FA)];
  };
  [J.elbow, J.hand] = arm(shR, "", 1);
  [J.elbow2, J.hand2] = arm(shL, "2", -1);
  if (!p.noLegs) {
    const leg = (root, s, m) => {
      const q = has(p, LEG_KEYS) && s ? s : "";
      const knee = add(root, V((p["th" + q] ?? 0) * m), FIG.TH * (p.ls ?? 1));
      const ank = add(knee, V((p["sh" + q] ?? 0) * m), FIG.SH * (p.ss ?? 1));
      return [knee, ank, add(ank, V(90 * m), 5)];
    };
    [J.knee, J.ank, J.toe] = leg(hipR, "", 1);
    [J.knee2, J.ank2, J.toe2] = leg(hipL, "2", -1);
  }
  return J;
}

// ---------- drawing ----------
const f1 = (n) => Math.round(n * 10) / 10;
const line = (a, b, cls, w) => `<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" class="${cls}"${w ? ` stroke-width="${w}"` : ""}/>`;
const poly = (pts, cls, w) => `<polyline points="${pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(" ")}" class="${cls}"${w ? ` stroke-width="${w}"` : ""}/>`;
const circ = (c, r, cls) => `<circle cx="${f1(c[0])}" cy="${f1(c[1])}" r="${r}" class="${cls}"/>`;

function propAt(J, at) {
  switch (at) {
    case "hand2": return J.hand2;
    case "hip": return [J.hip[0], J.hip[1] - 14];
    case "ank": return J.ank;
    case "knee": return J.knee;
    case "mid": return [(J.hand[0] + J.hand2[0]) / 2, (J.hand[1] + J.hand2[1]) / 2];
    default: return J.hand;
  }
}

function drawProp(pr, J) {
  switch (pr.k) {
    case "bench": {
      let s = line(pr.p1, pr.p2, "eq-solid", 6);
      if (!pr.noLegs) for (const p of [pr.p1, pr.p2]) s += line([p[0], p[1] + 3], [p[0], FLOOR], "eq", 3);
      return s;
    }
    case "box": return `<rect x="${pr.x}" y="${pr.y}" width="${pr.w}" height="${pr.h}" rx="3" class="eq-fill"/>`;
    case "wall": return line([pr.x, -20], [pr.x, FLOOR], "eq", 4);
    case "bar": return line([pr.x - 14, pr.y], [pr.x + 14, pr.y], "eq-solid", 5) + (pr.post ? line([pr.x + 14, pr.y], [pr.x + 14, FLOOR], "eq", 3) : "");
    case "dipbar": return circ([pr.x, pr.y], 4, "eq-dot") + line([pr.x, pr.y + 4], [pr.x, FLOOR], "eq", 3);
    case "cable": {
      const to = propAt(J, pr.to);
      return line(pr.from, to, "cable") + circ(pr.from, 4, "eq-dot");
    }
    case "barbell": {
      if (J.front) {
        const a = J.hand, b = J.hand2, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const u = [dx / l, dy / l], e1 = add(a, u, -28), e2 = add(b, u, 28);
        return line(e1, e2, "eq-solid", 3) + line(add(e1, [0, -10]), add(e1, [0, 10]), "plate", 7) + line(add(e2, [0, -10]), add(e2, [0, 10]), "plate", 7);
      }
      const c = propAt(J, pr.at);
      return circ(c, pr.r || 13, "plate-side") + circ(c, 2.5, "eq-dot");
    }
    case "dumbbell": {
      const pts = pr.at === "both" ? [J.hand, J.hand2] : [propAt(J, pr.at)];
      return pts.map((c) => (J.front || pr.flat)
        ? line(add(c, [-9, 0]), add(c, [9, 0]), "eq-solid", 3) + line(add(c, [-9, -5]), add(c, [-9, 5]), "plate", 5) + line(add(c, [9, -5]), add(c, [9, 5]), "plate", 5)
        : circ(c, 6, "plate-side") + circ(c, 2, "eq-dot")).join("");
    }
    case "platform": {
      const d = [J.ank[0] - J.hip[0], J.ank[1] - J.hip[1]], l = Math.hypot(...d) || 1, n = [-d[1] / l, d[0] / l];
      const c = add(J.ank, [d[0] / l, d[1] / l], 5);
      return line(add(c, n, -20), add(c, n, 20), "eq-solid", 6);
    }
    case "pad": return circ(propAt(J, pr.at), 5, "eq-fill");
    case "handle": return circ(propAt(J, pr.at), 3.5, "eq-dot");
    case "line": return line(pr.p1, pr.p2, "eq", pr.w || 3);
    default: return "";
  }
}

const FRONT_PROPS = new Set(["barbell", "dumbbell", "platform", "pad", "handle"]);

function drawFigure(J, props, opts = {}) {
  let back = "", front = "";
  for (const pr of props) (FRONT_PROPS.has(pr.k) ? (front += drawProp(pr, J)) : (back += drawProp(pr, J)));
  const fl = opts.floor === false ? "" : line([-200, FLOOR + 1], [440, FLOOR + 1], "floor");
  let fig = "";
  if (J.front) {
    if (J.knee) fig += poly([J.hipL, J.hipR], "limb", 7) + poly([J.hipR, J.knee, J.ank, J.toe], "limb") + poly([J.hipL, J.knee2, J.ank2, J.toe2], "limb");
    fig += line(J.hip, J.neck, "torso") + poly([J.sh2, J.sh], "limb", 8);
    fig += poly([J.sh, J.elbow, J.hand], "limb") + poly([J.sh2, J.elbow2, J.hand2], "limb");
    fig += circ(J.head, FIG.H, "head");
  } else {
    fig += `<g class="far">${poly([J.hip, J.knee2, J.ank2, J.toe2], "limb")}${poly([J.sh2, J.elbow2, J.hand2], "limb")}</g>`;
    fig += line(J.hip, J.neck, "torso") + circ(J.head, FIG.H, "head");
    fig += poly([J.hip, J.knee, J.ank, J.toe], "limb") + poly([J.sh, J.elbow, J.hand], "limb");
  }
  return fl + back + fig + front;
}

// ---------- interpolation ----------
const ANGLE_KEYS = new Set(["t", "hd", "ua", "fa", "th", "sh", "ft", "ua2", "fa2", "th2", "sh2", "ft2"]);
function lerpPose(a, b, u) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[k] ?? b[k], vb = b[k] ?? a[k];
    if (typeof va === "number" && typeof vb === "number") {
      const d = ANGLE_KEYS.has(k) ? ((((vb - va) % 360) + 540) % 360) - 180 : vb - va;
      out[k] = va + d * u;
    } else if (Array.isArray(va) && Array.isArray(vb)) out[k] = va.map((x, i) => x + (vb[i] - x) * u);
    else out[k] = u < 0.5 ? va : vb;
  }
  return out;
}
const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);

// ---------- player ----------
function demoFor(name) {
  const d = DEMOS[name];
  if (!d) return null;
  const frames = d.frames.map((f) => ({ ...(d.base || {}), ...f }));
  return { ...d, frames };
}
function renderPose(d, pose) {
  const J = d.view === "front" ? solveFront(pose) : solveSide(pose);
  return drawFigure(J, d.props || [], d);
}
// exercises with a 3D demo (OpenGym3D pack, see model3d.js). prop: equipment drawn in the hands;
// view: camera angle (side / front / q = three-quarter)
const MODELS_3D = {
  "Dumbbell Curl": { id: "bicep_curl", prop: "dumbbells" },
  "EZ-Bar Curl": { id: "bicep_curl", prop: "barbell" },
  "Hammer Curl": { id: "hammer_curl", prop: "dumbbells" },
  "Standing Calf Raise": { id: "calf_raise", view: "side" },
  "Dumbbell Calf Raise": { id: "calf_raise", prop: "dumbbells", view: "side" },
  "Dumbbell Front Raise": { id: "front_raise", prop: "dumbbells", view: "side" },
  "Dumbbell Lateral Raise": { id: "lateral_raise", prop: "dumbbells", view: "front" },
  "Deadlift": { id: "deadlift", prop: "barbell", view: "oblique" },
  "Barbell Romanian Deadlift": { id: "romanian_deadlift", prop: "barbell", view: "oblique" },
  "Dumbbell Romanian Deadlift": { id: "romanian_deadlift", prop: "dumbbells", view: "side" },
  "Bodyweight Squat": { id: "squat" },
  "Dumbbell Sumo Squat": { id: "sumo_squat", prop: "single", view: "front" },
  "Push-Up": { id: "push_up", view: "side" },
  "Plank": { id: "plank", view: "side" },
  "Wall Sit": { id: "wall_sit", prop: "wall", view: "side" },
  "Overhead DB Tricep Extension": { id: "overhead_tricep_extension", prop: "single" },
  "Superman Hold": { id: "superman", view: "side" },
};
const SVG_OPEN = `<svg viewBox="0 -20 240 192" class="demo-svg" aria-hidden="true">`;

// crop the drawing to where this demo's figure and equipment actually move
function fitBox(d) {
  const pts = [];
  for (const f of d.frames) {
    const J = d.view === "front" ? solveFront(f) : solveSide(f);
    for (const v of Object.values(J)) if (Array.isArray(v)) pts.push(v);
  }
  for (const pr of d.props || []) {
    for (const k of ["p1", "p2", "from"]) if (pr[k]) pts.push(pr[k]);
    if (pr.k === "box") pts.push([pr.x, pr.y], [pr.x + pr.w, pr.y + pr.h]);
    if (pr.k === "bar" || pr.k === "dipbar") pts.push([pr.x - 14, pr.y], [pr.x + 14, pr.y]);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let x0 = Math.min(...xs) - 18, x1 = Math.max(...xs) + 18;
  let y0 = Math.min(...ys) - 18, y1 = d.floor === false ? Math.max(...ys) + 12 : FLOOR + 8;
  // keep a pleasant shape: at least 4:3 wide, never taller than square
  let w = x1 - x0, h = y1 - y0;
  if (w < h) { const c = (x0 + x1) / 2; w = h; x0 = c - w / 2; }
  if (w < 150) { const c = (x0 + x1) / 2; w = 150; x0 = c - 75; }
  if (h < w * 0.62) { h = w * 0.62; y0 = y1 - h; }
  return `${f1(x0)} ${f1(y0)} ${f1(w)} ${f1(h)}`;
}
const svgOpen = (d) => `<svg viewBox="${fitBox(d)}" class="demo-svg" aria-hidden="true">`;

// Plays a demo into an element. Returns a stop() function.
function playDemo(el, name, { still = false } = {}) {
  const d = demoFor(name);
  if (!d) { el.innerHTML = `<div class="demo-missing">No demo for this exercise yet.</div>`; return () => {}; }
  const reduce = still || matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || d.frames.length === 1 && !d.hold) {
    // show start and end positions side by side instead of animating
    const ends = d.frames.length > 1 ? [d.frames[0], d.frames[Math.min(1, d.frames.length - 1)]] : [d.frames[0]];
    el.innerHTML = `<div class="demo-still">${ends.map((f, i) => `<figure>${svgOpen(d)}${renderPose(d, f)}</svg>
      <figcaption>${ends.length > 1 ? (i ? "End" : "Start") : "Hold"}</figcaption></figure>`).join("")}</div>`;
    return () => {};
  }
  el.innerHTML = `${svgOpen(d)}<g></g></svg>`;
  const g = el.querySelector("g");
  const segDur = (d.dur || 1.1) * 1000, holdDur = (d.pause ?? 0.35) * 1000;
  // sequence: ping-pong for 2 frames, loop for more
  const seq = d.frames.length === 2 ? [0, 1] : d.frames.map((_, i) => i);
  const loop = d.frames.length === 2 ? [0, 1, 0] : [...seq, 0];
  const cycle = (loop.length - 1) * (segDur + holdDur);
  let raf = 0, t0 = performance.now(), running = true;
  const frame = (now) => {
    if (!running) return;
    let pose;
    if (d.hold) {
      const s = Math.sin((now - t0) / 700);
      pose = { ...d.frames[0], y: (d.frames[0].y ?? 0) + s * 0.6 };
      if (d.frames[0].ank) pose.ank = [d.frames[0].ank[0], d.frames[0].ank[1]];
    } else {
      const tt = (now - t0) % cycle, step = segDur + holdDur;
      const i = Math.floor(tt / step), local = tt - i * step;
      const u = local < holdDur ? 0 : ease((local - holdDur) / segDur);
      pose = lerpPose(d.frames[loop[i]], d.frames[loop[i + 1]], u);
    }
    g.innerHTML = renderPose(d, pose);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => { running = false; cancelAnimationFrame(raf); };
}

// ---------- the demos ----------
const STAND = { t: 180, ank: [120, FLOOR], th: 0, sh: 0, ft: 90, ua: 0, fa: 0 };
const LIE = { x: 152, y: 108, t: -90, foot: [184, FLOOR], kb: -1 };            // on a flat bench, head left
const FLAT_BENCH = { k: "bench", p1: [78, 115], p2: [170, 115] };
const SEATED = { x: 100, y: 126, t: 180, foot: [146, FLOOR], kb: -1 };        // sitting on a bench/seat
const SEAT = { k: "box", x: 78, y: 131, w: 40, h: 33 };

// push-up geometry: ankles at (40,162), body straight at angle a (deg above floor)
function plankAt(a, extra = {}) {
  const c = Math.cos(rad(a)), s = Math.sin(rad(a));
  return { x: 40 + 72 * c, y: 162 - 72 * s, t: 90 + a, th: -(90 - a), sh: -(90 - a), ft: 10, ...extra };
}
// inverted row: heels at (40,162), body straight at angle a
function inclineBodyAt(a, extra = {}) {
  const c = Math.cos(rad(a)), s = Math.sin(rad(a));
  return { x: 40 + 72 * c, y: 162 - 72 * s, t: 90 + a, th: -(90 - a), sh: -(90 - a), ft: 170, ...extra };
}

const squatDeep = { t: 140, ank: [120, FLOOR], th: 100, sh: -28, ft: 90 };
const lungeStand = { ...STAND, ank: [150, FLOOR] };
const lungeLow = { t: 180, ank: [150, FLOOR], th: 90, sh: 0, th2: -20, sh2: -90, ft2: 20 };
const curlBase = { ...STAND, ua: 3 };
const hinge = { ank: [124, FLOOR], t: 130, th: 30, sh: -15 };
const glBridgeBase = { foot: [152, FLOOR], kb: -1 };

const DEMOS = {
  // ----- chest -----
  "Barbell Bench Press": { base: LIE, props: [FLAT_BENCH, { k: "barbell" }], frames: [{ hand: [108, 100], eb: 1 }, { hand: [104, 54], eb: 1 }] },
  "Dumbbell Bench Press": { base: LIE, props: [FLAT_BENCH, { k: "dumbbell" }], frames: [{ hand: [110, 100], eb: 1 }, { hand: [104, 54], eb: 1 }] },
  "Incline Barbell Press": {
    base: { x: 150, y: 118, t: -125, foot: [186, FLOOR], kb: -1 },
    props: [{ k: "bench", p1: [158, 129], p2: [106, 94] }, { k: "line", p1: [158, 129], p2: [182, 129], w: 6 }, { k: "barbell" }],
    frames: [{ hand: [116, 84], eb: 1 }, { hand: [110, 36], eb: 1 }],
  },
  "Incline Dumbbell Press": {
    base: { x: 150, y: 118, t: -125, foot: [186, FLOOR], kb: -1 },
    props: [{ k: "bench", p1: [158, 129], p2: [106, 94] }, { k: "line", p1: [158, 129], p2: [182, 129], w: 6 }, { k: "dumbbell" }],
    frames: [{ hand: [118, 84], eb: 1 }, { hand: [110, 36], eb: 1 }],
  },
  "Machine Chest Press": {
    base: { ...SEATED, x: 92 }, props: [SEAT, { k: "line", p1: [80, 131], p2: [76, 66], w: 6 }, { k: "handle" }],
    frames: [{ ua: -70, fa: 90 }, { ua: 90, fa: 90 }],
  },
  "Cable Fly": {
    view: "front", base: { x: 120, y: 92, t: 180, th: 6, sh: 4 },
    props: [{ k: "cable", from: [22, 8], to: "hand2" }, { k: "cable", from: [218, 8], to: "hand" }, { k: "handle" }, { k: "handle", at: "hand2" }],
    frames: [{ ua: 112, fa: 102 }, { ua: 22, fa: 12 }],
  },
  "Dumbbell Fly": {
    view: "front", base: { x: 120, y: 112, t: 180, tl: 0, hl: 0, noLegs: true },
    props: [{ k: "box", x: 104, y: 118, w: 32, h: 8 }, { k: "line", p1: [120, 126], p2: [120, FLOOR], w: 4 }, { k: "dumbbell", at: "both" }],
    frames: [{ ua: 172, fa: 176 }, { ua: 98, fa: 104 }], dur: 1.3,
  },
  "Push-Up": { frames: [plankAt(25.7, { hand: [150, FLOOR], eb: -1 }), plankAt(10, { hand: [150, FLOOR], eb: -1 })] },
  "Wide Push-Up": { frames: [plankAt(25.7, { hand: [150, FLOOR], eb: -1 }), plankAt(10, { hand: [150, FLOOR], eb: -1 })] },
  "Decline Push-Up": {
    props: [{ k: "box", x: 18, y: 140, w: 40, h: 24 }],
    frames: [
      { x: 40 + 72 * Math.cos(rad(13.7)), y: 138 - 72 * Math.sin(rad(13.7)), t: 103.7, th: -76.3, sh: -76.3, ft: 10, hand: [158, FLOOR], eb: -1 },
      { x: 40 + 72, y: 140, t: 89, th: -90, sh: -90, ft: 10, hand: [158, FLOOR], eb: -1 },
    ],
  },
  "Dips (Chest Lean)": {
    props: [{ k: "dipbar", x: 122, y: 92 }], floor: false,
    frames: [{ x: 106, y: 88, t: 165, hand: [122, 92], eb: 1, th: 10, sh: -40, ft: 120 }, { x: 100, y: 118, t: 152, hand: [122, 92], eb: 1, th: 10, sh: -40, ft: 120 }],
  },

  // ----- back -----
  "Lat Pulldown": {
    base: { x: 100, y: 118, t: 188, th: 90, sh: 0 },
    props: [{ k: "box", x: 78, y: 123, w: 40, h: 41 }, { k: "pad", at: "knee" }, { k: "cable", from: [116, -14], to: "hand" }, { k: "bar", x: 116, y: 0 }],
    frames: [{ hand: [114, 6], eb: 1 }, { hand: [110, 68], eb: 1 }],
  },
  "Seated Cable Row": {
    base: { x: 82, y: 150, th: 82, sh: 98, ft: 160 },
    props: [{ k: "box", x: 166, y: 124, w: 10, h: 40 }, { k: "cable", from: [222, 140], to: "hand" }, { k: "handle" }],
    frames: [{ t: 165, hrt: [8, 52], eb: 1 }, { t: 184, hrt: [-22, 10], eb: 1 }],
  },
  "Barbell Row": { base: hinge, props: [{ k: "barbell" }], frames: [{ hr: [0, 55] }, { hr: [-16, 24], eb: -1 }] },
  "Deadlift": {
    props: [{ k: "barbell" }],
    frames: [{ ank: [124, FLOOR], t: 112, th: 68, sh: -18, hand: [132, 152] }, { ank: [124, FLOOR], t: 180, th: 0, sh: 0, hand: [126, 97] }], dur: 1.3,
  },
  "Straight-Arm Pulldown": {
    base: { ank: [118, FLOOR], t: 162, th: 6, sh: -4 },
    props: [{ k: "cable", from: [200, 0], to: "hand" }, { k: "handle" }],
    frames: [{ ua: 148, fa: 150 }, { ua: 10, fa: 10 }],
  },
  "One-Arm Dumbbell Row": {
    base: { ank: [104, FLOOR], t: 104, th: 12, sh: -8, hand2: [170, 128], eb2: -1 },
    props: [{ k: "bench", p1: [150, 131], p2: [214, 131] }, { k: "dumbbell" }],
    frames: [{ hr: [0, 55] }, { hr: [-16, 20], eb: -1 }],
  },
  "Dumbbell Pullover": {
    base: LIE, props: [FLAT_BENCH, { k: "dumbbell", at: "mid" }],
    frames: [{ ua: 180, fa: 180 }, { ua: -104, fa: -104 }], dur: 1.4,
  },
  "Chest-Supported DB Row": {
    base: { ank: [92, FLOOR], t: 132, th: 18, sh: -10 },
    props: [{ k: "bench", p1: [112, 118], p2: [164, 72] }, { k: "line", p1: [112, 118], p2: [100, 140], w: 4 }, { k: "dumbbell" }],
    frames: [{ hr: [4, 55] }, { hr: [-14, 26], eb: -1 }],
  },
  "Pull-Up": {
    props: [{ k: "bar", x: 128, y: 0 }], floor: false,
    frames: [{ x: 124, y: 107, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }, { x: 122, y: 66, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }], dur: 1.3,
  },
  "Chin-Up": {
    props: [{ k: "bar", x: 128, y: 0 }], floor: false,
    frames: [{ x: 124, y: 107, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }, { x: 122, y: 66, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }], dur: 1.3,
  },
  "Inverted Row": {
    props: [{ k: "bar", x: 160, y: 96, post: true }],
    frames: [inclineBodyAt(5, { hand: [160, 96], eb: 1 }), inclineBodyAt(26, { hand: [160, 96], eb: 1 })],
  },
  "Superman Hold": {
    frames: [
      { x: 112, y: 157, t: 90, ua: 90, fa: 90, th: -90, sh: -90, ft: -170 },
      { x: 112, y: 157, t: 102, ua: 106, fa: 106, th: -102, sh: -102, ft: -170 },
    ], dur: 1.2, pause: 0.8,
  },

  // ----- shoulders -----
  "Overhead Barbell Press": { base: STAND, props: [{ k: "barbell" }], frames: [{ hand: [130, 40], eb: 1 }, { hand: [121, -13], eb: 1 }] },
  "Seated Dumbbell Press": { base: SEATED, props: [SEAT, { k: "dumbbell" }], frames: [{ hr: [12, -2], eb: 1 }, { hr: [2, -54], eb: 1 }] },
  "Arnold Press": { base: SEATED, props: [SEAT, { k: "dumbbell" }], frames: [{ hr: [16, 4], eb: 1 }, { hr: [2, -54], eb: 1 }] },
  "Machine Shoulder Press": {
    base: SEATED, props: [SEAT, { k: "line", p1: [80, 131], p2: [76, 66], w: 6 }, { k: "handle" }],
    frames: [{ hr: [12, -2], eb: 1 }, { hr: [3, -54], eb: 1 }],
  },
  "Dumbbell Lateral Raise": {
    view: "front", base: { x: 120, y: 92, t: 180 }, props: [{ k: "dumbbell", at: "both" }],
    frames: [{ ua: 8, fa: 10 }, { ua: 88, fa: 92 }],
  },
  "Cable Lateral Raise": {
    view: "front", base: { x: 120, y: 92, t: 180, ua2: 4, fa2: 4 }, props: [{ k: "cable", from: [70, 160], to: "hand" }, { k: "handle" }],
    frames: [{ ua: 8, fa: 10 }, { ua: 88, fa: 92 }],
  },
  "Rear Delt Fly": {
    view: "front", base: { x: 120, y: 98, t: 180, tl: 0.42, hl: 0.2, hy: 10, th: 4, sh: -2 }, props: [{ k: "dumbbell", at: "both" }],
    frames: [{ ua: 6, fa: 6 }, { ua: 84, fa: 88 }],
  },
  "Face Pull": {
    base: STAND, props: [{ k: "cable", from: [222, 34], to: "hand" }, { k: "handle" }],
    frames: [{ hr: [52, 4], eb: 1 }, { hr: [14, -12], eb: -1 }],
  },
  "Pike Push-Up": {
    frames: [{ x: 98, y: 96, t: 50, foot: [71, 163], kb: 1, hand: [178, FLOOR], eb: -1 }, { x: 115, y: 92, t: 30, foot: [71, 163], kb: 1, hand: [178, FLOOR], eb: -1 }],
  },
  "Plank Shoulder Taps": {
    frames: [
      plankAt(25.7, { hand: [150, FLOOR], eb: -1 }),
      plankAt(25.7, { hand: [146, 110], eb: -1, hand2: [150, FLOOR], eb2: -1 }),
      plankAt(25.7, { hand: [150, FLOOR], eb: -1 }),
      plankAt(25.7, { hand: [150, FLOOR], eb: -1, hand2: [146, 110], eb2: -1 }),
    ], dur: 0.6, pause: 0.15,
  },
  "Arm Circles": {
    view: "front", base: { x: 120, y: 92, t: 180 },
    frames: [{ ua: 82, fa: 82 }, { ua: 90, fa: 96 }, { ua: 98, fa: 98 }, { ua: 90, fa: 84 }], dur: 0.25, pause: 0,
  },

  // ----- arms -----
  "EZ-Bar Curl": { base: curlBase, props: [{ k: "barbell", r: 9 }], frames: [{ fa: 3 }, { fa: 152 }] },
  "Dumbbell Curl": { base: curlBase, props: [{ k: "dumbbell" }], frames: [{ fa: 3 }, { fa: 152 }] },
  "Hammer Curl": { base: curlBase, props: [{ k: "dumbbell" }], frames: [{ fa: 3 }, { fa: 150 }] },
  "Cable Curl": { base: curlBase, props: [{ k: "cable", from: [196, 160], to: "hand" }, { k: "handle" }], frames: [{ fa: 8 }, { fa: 152 }] },
  "Cable Tricep Pushdown": {
    base: { ...STAND, t: 172, ua: 6 }, props: [{ k: "cable", from: [140, -18], to: "hand" }, { k: "handle" }],
    frames: [{ fa: 140 }, { fa: 4 }],
  },
  "Overhead DB Tricep Extension": { base: { ...STAND, ua: 176 }, props: [{ k: "dumbbell" }], frames: [{ fa: -28 }, { fa: 178 }] },
  "Dumbbell Skull Crusher": { base: LIE, props: [FLAT_BENCH, { k: "dumbbell" }], frames: [{ ua: -170, fa: -78 }, { ua: -172, fa: -174 }] },
  "Close-Grip Bench Press": { base: LIE, props: [FLAT_BENCH, { k: "barbell" }], frames: [{ hand: [110, 100], eb: 1 }, { hand: [104, 54], eb: 1 }] },
  "Diamond Push-Up": { frames: [plankAt(25.7, { hand: [148, FLOOR], eb: -1 }), plankAt(10, { hand: [148, FLOOR], eb: -1 })] },
  "Bench Dips": {
    base: { foot: [168, FLOOR], kb: -1, hand: [88, 121], eb: -1 },
    props: [{ k: "bench", p1: [28, 124], p2: [88, 124] }],
    frames: [{ x: 92, y: 120, t: 180 }, { x: 92, y: 146, t: 178 }],
  },

  // ----- legs -----
  "Barbell Back Squat": {
    base: { armRel: true, ua: -65, fa: 135 }, props: [{ k: "barbell" }],
    frames: [{ ...STAND, armRel: true, ua: -25, fa: 175 }, { ...squatDeep, armRel: true, ua: -25, fa: 175 }], dur: 1.3,
  },
  "Goblet Squat": { props: [{ k: "dumbbell" }], frames: [{ ...STAND, armRel: true, ua: 15, fa: 170 }, { ...squatDeep, armRel: true, ua: 15, fa: 170 }], dur: 1.3 },
  "Bodyweight Squat": { frames: [{ ...STAND }, { ...squatDeep, ua: 88, fa: 90 }] },
  "Jump Squat": {
    frames: [{ ...STAND }, { ...squatDeep, ua: -30, fa: -30 }, { ...STAND, ank: [120, 138], ft: 30, ua: 160, fa: 170 }], dur: 0.45, pause: 0.05,
  },
  "Wall Sit": { hold: true, props: [{ k: "wall", x: 92 }], frames: [{ x: 100, y: 128, t: 180, th: 90, sh: 0, ua: 10, fa: 80 }] },
  "Leg Press": {
    base: { x: 82, y: 130, t: -130, kb: 1, hand: [96, 140], eb: 1 },
    props: [{ k: "bench", p1: [92, 138], p2: [38, 96], noLegs: true }, { k: "line", p1: [92, 140], p2: [92, FLOOR], w: 4 }, { k: "platform" }],
    frames: [{ foot: [118, 90] }, { foot: [146, 72] }],
  },
  "Leg Extension": {
    base: { x: 100, y: 116, t: 182, th: 90, ua: 10, fa: 40 },
    props: [{ k: "box", x: 76, y: 121, w: 46, h: 43 }, { k: "line", p1: [80, 121], p2: [76, 60], w: 6 }, { k: "pad", at: "ank" }],
    frames: [{ sh: -6 }, { sh: 86 }],
  },
  "Lying Leg Curl": {
    base: { x: 104, y: 110, t: 90, th: -90, hand: [170, 124], eb: 1 },
    props: [{ k: "bench", p1: [56, 117], p2: [178, 117] }, { k: "pad", at: "ank" }],
    frames: [{ sh: -92, ft: -170 }, { sh: 168, ft: -100 }],
  },
  "Standing Calf Raise": {
    base: { t: 180, th: 0, sh: 0, toe: [138, 150], ua: 0, fa: 0 }, props: [{ k: "box", x: 132, y: 150, w: 40, h: 14 }],
    frames: [{ ft: 104 }, { ft: 48 }], dur: 0.8,
  },
  "Single-Leg Calf Raise": {
    base: { t: 180, th: 0, sh: 0, toe: [138, 150], th2: 6, sh2: -110, ft2: -160, hand: [170, 80], eb: 1 },
    props: [{ k: "box", x: 132, y: 150, w: 40, h: 14 }, { k: "wall", x: 174 }],
    frames: [{ ft: 104 }, { ft: 48 }], dur: 0.8,
  },
  "Dumbbell Romanian Deadlift": {
    props: [{ k: "dumbbell" }],
    frames: [{ ...STAND, ank: [122, FLOOR] }, { ank: [122, FLOOR], t: 102, th: 12, sh: -8, ua: 0, fa: 0 }], dur: 1.3,
  },
  "Dumbbell Walking Lunge": { props: [{ k: "dumbbell" }], frames: [lungeStand, lungeLow] },
  "Reverse Lunge": { frames: [lungeStand, lungeLow] },
  "Bulgarian Split Squat": {
    props: [{ k: "box", x: 50, y: 150, w: 40, h: 14 }, { k: "dumbbell" }],
    frames: [{ t: 180, ank: [150, FLOOR], th: 40, sh: -8, foot2: [80, 146], kb2: 1, ft2: -150 }, { t: 180, ank: [150, FLOOR], th: 90, sh: 0, foot2: [80, 146], kb2: 1, ft2: -150 }],
  },

  // ----- glutes -----
  "Barbell Hip Thrust": {
    base: { foot: [158, FLOOR], kb: -1, ua: -95, fa: -40 },
    props: [{ k: "bench", p1: [26, 123], p2: [74, 123] }, { k: "barbell", at: "hip" }],
    frames: [{ x: 108, y: 148, t: -126 }, { x: 122, y: 118, t: -90 }],
  },
  "Dumbbell Hip Thrust": {
    base: { foot: [158, FLOOR], kb: -1, ua: -95, fa: -40 },
    props: [{ k: "bench", p1: [26, 123], p2: [74, 123] }, { k: "dumbbell", at: "hip", flat: true }],
    frames: [{ x: 108, y: 148, t: -126 }, { x: 122, y: 118, t: -90 }],
  },
  "Glute Bridge": { base: { ...glBridgeBase, hand: [100, 162] }, frames: [{ x: 112, y: 158, t: -90 }, { x: 110, y: 128, t: -58 }] },
  "Single-Leg Glute Bridge": {
    base: { ...glBridgeBase, hand: [100, 162] },
    frames: [{ x: 112, y: 158, t: -90, th2: 100, sh2: 100 }, { x: 110, y: 128, t: -58, th2: 122, sh2: 122 }],
  },
  "Cable Kickback": {
    base: { x: 120, y: 92, t: 165, th2: 0, sh2: 0, hr: [30, 22] },
    props: [{ k: "cable", from: [30, 158], to: "ank" }, { k: "line", p1: [170, 60], p2: [170, FLOOR], w: 4 }],
    frames: [{ th: 6, sh: -4 }, { th: -52, sh: -40 }],
  },
  "Hip Abduction Machine": {
    view: "front", base: { x: 120, y: 118, t: 180, ls: 0.35, ua: 22, fa: 6 },
    props: [{ k: "box", x: 96, y: 122, w: 48, h: 42 }],
    frames: [{ th: 8, sh: 2 }, { th: 62, sh: 6 }],
  },
  "Dumbbell Step-Up": {
    props: [{ k: "box", x: 140, y: 130, w: 60, h: 34 }, { k: "dumbbell" }],
    frames: [{ t: 176, ank: [152, 130], th: 100, sh: -30, foot2: [110, FLOOR], kb2: 1 }, { t: 180, ank: [152, 130], th: 0, sh: 0, th2: 70, sh2: -10 }], dur: 1.2,
  },
  "Donkey Kick": {
    base: { x: 90, y: 128, t: 112.3, hand: [136, FLOOR], eb: 1, th2: 0, sh2: -90, ft2: -170 },
    frames: [{ th: 0, sh: -90, ft: -170 }, { th: -102, sh: 172, ft: -90 }],
  },

  "Hip Thrust Machine": {
    base: { foot: [158, FLOOR], kb: -1, ua: -95, fa: -40 },
    props: [{ k: "bench", p1: [26, 123], p2: [74, 123] }, { k: "pad", at: "hip" }, { k: "line", p1: [30, 70], p2: [30, FLOOR], w: 4 }],
    frames: [{ x: 108, y: 148, t: -126 }, { x: 122, y: 118, t: -90 }],
  },
  "Barbell Romanian Deadlift": {
    props: [{ k: "barbell" }],
    frames: [{ ...STAND, ank: [122, FLOOR], ua: 4, fa: 4 }, { ank: [122, FLOOR], t: 104, th: 12, sh: -8, ua: 4, fa: 4 }], dur: 1.3,
  },
  "Cable Pull-Through": {
    base: { ank: [140, FLOOR], eb: 1 },
    props: [{ k: "cable", from: [40, 150], to: "hand" }, { k: "handle" }],
    frames: [{ t: 128, th: 16, sh: -12, hr: [-6, 54] }, { t: 178, th: 0, sh: 0, hr: [6, 53] }], dur: 1.2,
  },
  "45° Back Extension": {
    base: { ank: [70, 150], th: -45, sh: -45, ft: 45, hrt: [-24, 10], eb: -1 },
    props: [{ k: "line", p1: [108, 116], p2: [130, 94], w: 7 }, { k: "line", p1: [119, 105], p2: [96, FLOOR], w: 3 }, { k: "line", p1: [62, 150], p2: [80, 132], w: 5 }],
    frames: [{ t: 40 }, { t: 135 }], dur: 1.2,
  },
  "Cable Hip Abduction": {
    view: "front", base: { x: 120, y: 92, t: 180, th2: 2, sh2: 0, ua: 14, fa: 6, ua2: 10, fa2: 4 },
    props: [{ k: "cable", from: [40, 160], to: "ank" }],
    frames: [{ th: 3, sh: 3 }, { th: 38, sh: 38 }],
  },
  "Dumbbell Sumo Squat": {
    view: "front", base: { x: 120, ua: -14, fa: -6 },
    props: [{ k: "dumbbell", at: "mid" }],
    frames: [{ y: 103, t: 180, th: 32, sh: 32 }, { y: 117, t: 180, th: 72, sh: 8 }],
  },
  "Dumbbell Single-Leg RDL": {
    props: [{ k: "dumbbell" }],
    frames: [{ ...STAND, ank: [122, FLOOR], th2: 0, sh2: 0 }, { ank: [122, FLOOR], t: 100, th: 8, sh: -4, ua: 0, fa: 0, th2: -78, sh2: -78, ft2: -170 }], dur: 1.3,
  },
  "Dumbbell Glute Bridge": {
    base: { ...glBridgeBase, hand: [100, 162] }, props: [{ k: "dumbbell", at: "hip", flat: true }],
    frames: [{ x: 112, y: 158, t: -90 }, { x: 110, y: 128, t: -58 }],
  },
  "Single-Leg Hip Thrust": {
    base: { foot: [158, FLOOR], kb: -1, ua: -95, fa: -40 },
    props: [{ k: "bench", p1: [26, 123], p2: [74, 123] }],
    frames: [{ x: 108, y: 148, t: -126, th2: 78, sh2: 78 }, { x: 122, y: 118, t: -90, th2: 90, sh2: 90 }],
  },
  "Side-Lying Leg Raise": {
    base: { x: 130, y: 157, t: -90, hd: -10, hand: [124, 150], eb: -1, hand2: [62, 160], eb2: 1, th2: 90, sh2: 90, ft2: 180, ft: 180 },
    frames: [{ th: 88, sh: 88 }, { th: 124, sh: 124 }],
  },

  // ----- more exercises -----
  "Pec Deck": {
    view: "front", base: { x: 120, y: 118, t: 180, ls: 0.35, th: 8, sh: 2 },
    props: [{ k: "box", x: 96, y: 122, w: 48, h: 42 }],
    frames: [{ ua: 96, fa: 180 }, { ua: -22, fa: 180 }],
  },
  "Incline Machine Press": {
    base: { ...SEATED, x: 92, t: 190 }, props: [SEAT, { k: "line", p1: [80, 131], p2: [70, 66], w: 6 }, { k: "handle" }],
    frames: [{ hr: [16, 6], eb: 1 }, { hr: [44, -30], eb: 1 }],
  },
  "Low-to-High Cable Fly": {
    view: "front", base: { x: 120, y: 92, t: 180, th: 6, sh: 4 },
    props: [{ k: "cable", from: [22, 158], to: "hand2" }, { k: "cable", from: [218, 158], to: "hand" }, { k: "handle" }, { k: "handle", at: "hand2" }],
    frames: [{ hand: [168, 128], hand2: [72, 128] }, { hand: [140, 90], hand2: [100, 90] }],
  },
  "Incline Dumbbell Fly": {
    view: "front", base: { x: 120, y: 112, t: 180, tl: 0, hl: 0, noLegs: true },
    props: [{ k: "box", x: 104, y: 118, w: 32, h: 8 }, { k: "line", p1: [120, 126], p2: [120, FLOOR], w: 4 }, { k: "dumbbell", at: "both" }],
    frames: [{ ua: 172, fa: 176 }, { ua: 98, fa: 104 }], dur: 1.3,
  },
  "Dumbbell Floor Press": {
    base: { x: 130, y: 157, t: -90, foot: [160, FLOOR], kb: -1 }, props: [{ k: "dumbbell" }],
    frames: [{ hand: [88, 132], eb: 1 }, { hand: [82, 103], eb: 1 }],
  },
  "Incline Push-Up": {
    props: [{ k: "bench", p1: [130, 127], p2: [200, 127] }],
    frames: [plankAt(45, { hand: [140, 124], eb: 1 }), plankAt(32, { hand: [140, 124], eb: 1 })],
  },
  "T-Bar Row": { base: hinge, props: [{ k: "barbell" }], frames: [{ hr: [0, 55] }, { hr: [-16, 24], eb: -1 }] },
  "Machine Row": {
    base: { ...SEATED, x: 92, t: 180 },
    props: [SEAT, { k: "line", p1: [118, 70], p2: [118, 118], w: 6 }, { k: "handle" }],
    frames: [{ hrt: [-6, 54], eb: 1 }, { hrt: [-22, 12], eb: 1 }],
  },
  "Assisted Pull-Up": {
    props: [{ k: "bar", x: 128, y: 0 }, { k: "pad", at: "knee" }], floor: false,
    frames: [{ x: 124, y: 107, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }, { x: 122, y: 66, t: 180, hand: [128, 0], eb: 1, th: 12, sh: -70 }], dur: 1.3,
  },
  "Renegade Row": {
    props: [{ k: "dumbbell", at: "both" }],
    frames: [plankAt(25.7, { hand: [150, FLOOR], eb: -1 }), plankAt(25.7, { hand: [138, 128], eb: 1, hand2: [150, FLOOR], eb2: -1 })],
  },
  "Door Frame Row": {
    base: { ank: [130, FLOOR], ft: 90, hand: [146, 62], eb: -1 }, props: [{ k: "line", p1: [150, 0], p2: [150, FLOOR], w: 5 }],
    frames: [{ t: 196, th: 16, sh: 16 }, { t: 186, th: 6, sh: 6 }],
  },
  "Reverse Pec Deck": {
    view: "front", base: { x: 120, y: 118, t: 180, ls: 0.35, th: 8, sh: 2 },
    props: [{ k: "box", x: 96, y: 122, w: 48, h: 42 }],
    frames: [{ ua: 20, fa: 16 }, { ua: 90, fa: 90 }],
  },
  "Landmine Press": {
    base: { ...STAND, ank: [116, FLOOR] }, props: [{ k: "handle" }, { k: "cable", from: [30, 160], to: "hand" }],
    frames: [{ hr: [14, 6], eb: 1 }, { hr: [44, -30], eb: 1 }],
  },
  "Dumbbell Front Raise": { base: STAND, props: [{ k: "dumbbell" }], frames: [{ ua: 4, fa: 4 }, { ua: 92, fa: 92 }] },
  "Dumbbell Upright Row": {
    view: "front", base: { x: 120, y: 92, t: 180 }, props: [{ k: "dumbbell", at: "both" }],
    frames: [{ hand: [126, 140], hand2: [114, 140], eb: -1, eb2: -1 }, { hand: [126, 72], hand2: [114, 72], eb: -1, eb2: -1 }],
  },
  "Decline Pike Push-Up": {
    props: [{ k: "box", x: 30, y: 128, w: 44, h: 36 }],
    frames: [{ x: 98, y: 84, t: 40, foot: [62, 128], kb: 1, hand: [168, FLOOR], eb: -1 }, { x: 112, y: 82, t: 24, foot: [62, 128], kb: 1, hand: [168, FLOOR], eb: -1 }],
  },
  "Preacher Curl": {
    base: { ...SEATED, t: 172, ua: 48 },
    props: [SEAT, { k: "line", p1: [104, 92], p2: [132, 118], w: 6 }, { k: "barbell", r: 9 }],
    frames: [{ fa: 70 }, { fa: 176 }],
  },
  "Overhead Cable Tricep Extension": {
    base: { ...STAND, t: 168, ua: 150 }, props: [{ k: "cable", from: [30, 40], to: "hand" }, { k: "handle" }],
    frames: [{ fa: -10 }, { fa: 150 }],
  },
  "Incline Dumbbell Curl": {
    base: { x: 150, y: 118, t: -125, foot: [186, FLOOR], kb: -1, ua: -6 },
    props: [{ k: "bench", p1: [158, 129], p2: [106, 94] }, { k: "line", p1: [158, 129], p2: [182, 129], w: 6 }, { k: "dumbbell" }],
    frames: [{ fa: -4 }, { fa: 140 }],
  },
  "Concentration Curl": {
    base: { ...SEATED, t: 150, ua: 18 }, props: [SEAT, { k: "dumbbell" }],
    frames: [{ fa: 14 }, { fa: 160 }],
  },
  "Dumbbell Tricep Kickback": {
    base: { ank: [104, FLOOR], t: 104, th: 12, sh: -8, hand2: [170, 128], eb2: -1, ua: -76 },
    props: [{ k: "bench", p1: [150, 131], p2: [214, 131] }, { k: "dumbbell" }],
    frames: [{ fa: 4 }, { fa: -80 }],
  },
  "Bodyweight Tricep Extension": {
    props: [{ k: "bench", p1: [130, 127], p2: [200, 127] }],
    frames: [plankAt(45, { hand: [146, 124], eb: -1 }), plankAt(30, { hand: [146, 124], eb: -1 })],
  },
  "Hack Squat": {
    base: { armRel: true, ua: -25, fa: 175 }, props: [{ k: "pad", at: "hand" }],
    frames: [{ ...STAND, t: 166, armRel: true, ua: -25, fa: 175 }, { ...squatDeep, t: 150, armRel: true, ua: -25, fa: 175 }], dur: 1.3,
  },
  "Front Squat": {
    props: [{ k: "barbell", r: 11 }],
    frames: [{ ...STAND, ua: 0, fa: 0, hr: [12, 2], eb: -1 }, { ...squatDeep, t: 152, ua: 0, fa: 0, hrt: [2, 14], eb: -1 }], dur: 1.3,
  },
  "Seated Leg Curl": {
    base: { x: 100, y: 116, t: 182, th: 90, ua: 10, fa: 40 },
    props: [{ k: "box", x: 76, y: 121, w: 46, h: 43 }, { k: "line", p1: [80, 121], p2: [76, 60], w: 6 }, { k: "pad", at: "ank" }, { k: "pad", at: "knee" }],
    frames: [{ sh: 84 }, { sh: -16 }],
  },
  "Seated Calf Raise": {
    base: { t: 180, th: 90, sh: 0, toe: [150, 150], ua: 10, fa: 70 },
    props: [{ k: "box", x: 144, y: 150, w: 36, h: 14 }, { k: "pad", at: "knee" }],
    frames: [{ ft: 108 }, { ft: 52 }], dur: 0.8,
  },
  "Dumbbell Calf Raise": {
    base: { t: 180, th: 0, sh: 0, toe: [138, 150], ua: 0, fa: 0 }, props: [{ k: "box", x: 132, y: 150, w: 40, h: 14 }, { k: "dumbbell" }],
    frames: [{ ft: 104 }, { ft: 48 }], dur: 0.8,
  },
  "Lateral Lunge": {
    view: "front", base: { ua: 4, fa: 60, ua2: 4, fa2: 60 },
    frames: [{ x: 120, y: 103, t: 180, th: 32, sh: 32, th2: 32, sh2: 32 }, { x: 142, y: 123, t: 172, th: 75.7, sh: -31.3, th2: 56.7, sh2: 56.7 }],
  },
  "Split Squat": {
    base: { t: 180, ank: [150, FLOOR], ua: 0, fa: 0, foot2: [68, 155], kb2: -1, ft2: 70 },
    frames: [{ th: 66, sh: -4 }, { th: 90, sh: 0 }],
  },
  "Ab Wheel Rollout": {
    props: [{ k: "barbell", r: 8 }],
    frames: [{ x: 100, y: 124, t: 128, th: 0, sh: -90, ft: -170, hand: [146, 154], eb: 1 }, { x: 128, y: 137, t: 98, th: -40, sh: -90, ft: -170, hand: [218, 154], eb: 1 }], dur: 1.4,
  },
  "Cable Woodchopper": {
    view: "front", base: { x: 120, y: 92, t: 180, th: 12, sh: 12, th2: 12, sh2: 12 },
    props: [{ k: "cable", from: [222, 0], to: "hand" }, { k: "handle" }],
    frames: [{ hand: [170, 24], hand2: [160, 30] }, { hand: [102, 84], hand2: [94, 90] }],
  },
  "Decline Sit-Up": {
    base: { x: 132, y: 116, th: 150, sh: 70, ft: 100, hrt: [-16, 10], eb: 1 },
    props: [{ k: "bench", p1: [60, 150], p2: [150, 112] }, { k: "pad", at: "ank" }],
    frames: [{ t: -68 }, { t: 168 }], dur: 1.2,
  },
  "Dumbbell Weighted Crunch": {
    base: { x: 132, y: 157, foot: [164, FLOOR], kb: -1, hrt: [-16, 12], eb: 1 }, props: [{ k: "dumbbell" }],
    frames: [{ t: -90 }, { t: -124 }],
  },
  "Hollow Body Hold": { hold: true, frames: [{ x: 120, y: 157, t: -100, ua: -102, fa: -102, th: 102, sh: 102, ft: 180 }] },
  "Reverse Crunch": {
    base: { ua: 90, fa: 90 },
    frames: [{ x: 132, y: 158, t: -90, th: 140, sh: 50 }, { x: 128, y: 150, t: -80, th: 170, sh: 95 }],
  },

  // ----- core -----
  "Cable Crunch": {
    base: { x: 110, y: 128, th: 0, sh: -90, ft: -170, hrt: [10, 10], eb: 1 },
    props: [{ k: "cable", from: [150, -18], to: "hand" }],
    frames: [{ t: 172 }, { t: 112 }],
  },
  "Hanging Knee Raise": {
    props: [{ k: "bar", x: 120, y: -6 }], floor: false,
    frames: [{ x: 118, y: 99, t: 180, hand: [120, -6], th: 4, sh: 0 }, { x: 118, y: 99, t: 176, hand: [120, -6], th: 98, sh: 6 }],
  },
  "Pallof Press": {
    base: { ...STAND, eb: -1 }, props: [{ k: "cable", from: [30, 70], to: "hand" }, { k: "handle" }],
    frames: [{ hrt: [-22, 12] }, { hrt: [-20, 52] }], pause: 0.6,
  },
  "Dumbbell Russian Twist": {
    view: "front", base: { x: 120, y: 140, t: 180, tl: 0.8, ls: 0.6, ss: 0.6, th: 150, sh: 20 },
    props: [{ k: "dumbbell", at: "mid" }],
    frames: [{ hand: [100, 126], hand2: [92, 128], eb: 1, eb2: 1 }, { hand: [148, 128], hand2: [140, 126], eb: 1, eb2: 1 }],
  },
  "Dumbbell Side Bend": {
    view: "front", base: { x: 120, y: 92, ua: 0, fa: 0 }, props: [{ k: "dumbbell" }],
    frames: [{ t: 180 }, { t: 164 }],
  },
  "Weighted Dead Bug": {
    base: { x: 132, y: 158, t: -90, ua: 180, fa: 180, th: 180, sh: 90 }, props: [{ k: "dumbbell", at: "mid" }],
    frames: [{ th2: 180, sh2: 90 }, { th2: 96, sh2: 96 }, { th2: 180, sh2: 90 }, { th: 96, sh: 96, th2: 180, sh2: 90 }], dur: 0.9,
  },
  "Dead Bug": {
    base: { x: 132, y: 158, t: -90, th: 180, sh: 90 },
    frames: [
      { ua: 180, fa: 180, th2: 180, sh2: 90 },
      { ua: -96, fa: -96, ua2: 180, fa2: 180, th2: 96, sh2: 96 },
      { ua: 180, fa: 180, th2: 180, sh2: 90 },
      { ua: 180, fa: 180, ua2: -96, fa2: -96, th: 96, sh: 96, th2: 180, sh2: 90 },
    ], dur: 0.9,
  },
  "Plank": { hold: true, frames: [plankAt(13.3, { ua: 0, fa: 90, ft: 10 })] },
  "Side Plank": { hold: true, frames: [plankAt(16, { ua: 0, fa: 90, ua2: 180, fa2: 180, ft: 90 })] },
  "Bicycle Crunch": {
    base: { x: 132, y: 158, t: -110, hrt: [8, -10], eb: -1 },
    frames: [{ th: -160, sh: 100, th2: 100, sh2: 100 }, { th: 100, sh: 100, th2: -160, sh2: 100 }], dur: 0.7,
  },
  "Leg Raise": { base: { x: 132, y: 158, t: -90, hand: [110, 162], eb: 1 }, frames: [{ th: 97, sh: 97 }, { th: 176, sh: 176 }], dur: 1.2 },
  "Mountain Climbers": {
    base: { ...plankAt(25.7), hand: [150, FLOOR], eb: -1 },
    frames: [{ th: 38, sh: -24, ft: 60, th2: -64.3, sh2: -64.3 }, { th: -64.3, sh: -64.3, th2: 38, sh2: -24, ft2: 60 }], dur: 0.35, pause: 0.05,
  },
};
