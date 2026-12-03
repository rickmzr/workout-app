// 3D form demos: an animated human from the OpenGym3D exercise pack (MIT, see 3d/LICENSE),
// loaded only when a "How to do it" sheet opens for an exercise that has one.
// The body (3d/body.glb) is shared; each exercise brings its own motion + muscle colours (3d/motions/*.json).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

let renderer = null, body = null, bodyPromise = null;
const motions = new Map();
const sanitize = THREE.PropertyBinding.sanitizeNodeName;

function getRenderer() {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });   // throws if WebGL is unavailable
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.domElement.className = "demo-3d";
  return renderer;
}

function loadBody() {
  bodyPromise ??= new GLTFLoader().loadAsync("3d/body.glb").then((g) => {
    const scene = g.scene, bones = {};
    let mesh = null;
    scene.traverse((o) => {
      if (o.isBone) bones[o.name] = { o, q: o.quaternion.clone(), p: o.position.clone() };
      if (o.isSkinnedMesh) { mesh = o; o.frustumCulled = false; }
    });
    body = { scene, bones, mesh };
    return body;
  });
  return bodyPromise;
}

function loadMotion(id) {
  if (!motions.has(id)) motions.set(id, fetch(`3d/motions/${id}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  return motions.get(id);
}

const int16 = (b64) => { const bin = atob(b64), out = new Int16Array(bin.length / 2), v = new DataView(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) v.setUint8(i, bin.charCodeAt(i));
  for (let i = 0; i < out.length; i++) out[i] = v.getInt16(i * 2, true);
  return out; };
const uint16 = (b64) => { const s = int16(b64); return new Uint16Array(s.buffer); };

function clipFor(m) {
  const tracks = m.tracks.map((t) => {
    const raw = int16(t.d), n = t.p === "q" ? 4 : 3, scale = t.p === "q" ? 32767 : 10000;
    const vals = Float32Array.from(raw, (x) => x / scale);
    const keys = vals.length / n;
    if (keys !== 1 && keys !== m.times.length) return null;   // malformed: skip rather than stall the mixer
    const times = keys === 1 ? [0] : m.times;
    const name = `${sanitize(t.bone)}.${t.p === "q" ? "quaternion" : "position"}`;
    return t.p === "q" ? new THREE.QuaternionKeyframeTrack(name, times, vals) : new THREE.VectorKeyframeTrack(name, times, vals);
  });
  return new THREE.AnimationClip(m.id, m.dur, tracks.filter(Boolean));
}

function paintMuscles(mesh, colors) {
  const attr = mesh.geometry.getAttribute("color"), rle = uint16(colors.rle), n = attr.itemSize;
  let v = 0;
  for (let i = 0; i < rle.length; i += 2) {
    const c = colors.palette[rle[i]];
    for (let k = 0; k < rle[i + 1]; k++, v++) { attr.array[v * n] = c[0]; attr.array[v * n + 1] = c[1]; attr.array[v * n + 2] = c[2]; }
  }
  attr.needsUpdate = true;
}

// ---------- equipment, positioned in the hands every frame ----------
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
function makeProps(kind) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.6, roughness: 0.35 });
  const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(css("--accent")), roughness: 0.5 });
  const group = new THREE.Group();
  const bar = (len, r) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), steel); return m; };
  const disc = (r, w) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), plate);
  const dumbbell = () => {
    const g = new THREE.Group(); g.add(bar(0.16, 0.014));
    for (const s of [-1, 1]) { const d = disc(0.05, 0.035); d.position.y = s * 0.07; g.add(d); }
    return g;
  };
  if (kind === "barbell") {
    const g = new THREE.Group(); g.add(bar(1.6, 0.013));
    for (const s of [-1, 1]) { const d = disc(0.17, 0.05); d.position.y = s * 0.62; g.add(d); }
    group.add(g); group.userData = { kind, parts: [g] };
  } else if (kind === "dumbbells") {
    const a = dumbbell(), b = dumbbell(); group.add(a, b); group.userData = { kind, parts: [a, b] };
  } else if (kind === "single") {
    const a = dumbbell(); a.scale.setScalar(1.25); group.add(a); group.userData = { kind, parts: [a] };
  }
  return group;
}
const tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
function grip(bones, side, out) {
  // between the wrist and the knuckles of the middle finger
  const w = bones[sanitize(`wrist.${side}`)]?.o, f = bones[sanitize(`finger3-1.${side}`)]?.o;
  w.getWorldPosition(out); if (f) out.lerp(f.getWorldPosition(tmp.d), 0.6);
  return out;
}
function placeProps(props, bones) {
  const { kind, parts } = props.userData || {};
  if (!kind) return;
  const L = grip(bones, "L", new THREE.Vector3()), R = grip(bones, "R", new THREE.Vector3());
  const along = (obj, dir) => obj.quaternion.setFromUnitVectors(tmp.up, dir.clone().normalize());
  if (kind === "barbell") {
    parts[0].position.copy(L).add(R).multiplyScalar(0.5);
    along(parts[0], tmp.a.copy(R).sub(L).lengthSq() > 1e-4 ? tmp.a.copy(R).sub(L) : tmp.a.set(1, 0, 0));
  } else if (kind === "dumbbells") {
    [[parts[0], L, "L"], [parts[1], R, "R"]].forEach(([p, at, s]) => {
      p.position.copy(at);
      const i = bones[sanitize(`finger2-1.${s}`)]?.o, k = bones[sanitize(`finger5-1.${s}`)]?.o;   // across the palm
      if (i && k) along(p, i.getWorldPosition(tmp.b).sub(k.getWorldPosition(tmp.c)));
    });
  } else if (kind === "single") {
    parts[0].position.copy(L).add(R).multiplyScalar(0.5);
    parts[0].quaternion.identity();
  }
}

// ---------- the player ----------
export async function play(el, spec, { still = false, alive = () => true } = {}) {
  const r = getRenderer();
  const [b, m] = await Promise.all([loadBody(), loadMotion(spec.id)]);
  if (!alive()) return null;
  const { scene: man, bones, mesh } = b;
  // reset to the rest pose (each clip only animates the bones it moves)
  for (const k in bones) { bones[k].o.quaternion.copy(bones[k].q); bones[k].o.position.copy(bones[k].p); }
  paintMuscles(mesh, m.colors);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.0));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-2, 4, 3); scene.add(sun);
  scene.add(man);
  const props = makeProps(spec.prop); scene.add(props);

  const clip = clipFor(m), mixer = new THREE.AnimationMixer(man);
  mixer.clipAction(clip).play();

  // frame the whole rep: bounding box over a dozen poses
  const box = new THREE.Box3(), fb = new THREE.Box3();
  for (let i = 0; i <= 12; i++) {
    mixer.setTime((i / 12) * clip.duration); man.updateMatrixWorld(true); placeProps(props, bones);
    mesh.computeBoundingBox();   // skinned: recompute for this pose (three caches the first one)
    box.union(fb.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld));
    if (props.children.length) box.union(fb.setFromObject(props));
  }
  const floorY = box.min.y;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.75 + 0.3, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(css("--surface-2")) }));
  floor.rotation.x = -Math.PI / 2; floor.position.set((box.min.x + box.max.x) / 2, floorY - 0.002, (box.min.z + box.max.z) / 2);
  scene.add(floor);
  if (spec.prop === "wall") {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 0.04), new THREE.MeshStandardMaterial({ color: new THREE.Color(css("--surface-2")) }));
    wall.position.set((box.min.x + box.max.x) / 2, floorY + 0.8, box.min.z - 0.03); scene.add(wall);
  }
  const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 0.5);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const dirs = { side: [-1, 0.18, 0.05], front: [0.12, 0.12, 1], q: [-0.85, 0.25, 1], oblique: [-1, 0.2, 0.75] };
  let azimuth = Math.atan2(...[dirs[spec.view || "q"][0], dirs[spec.view || "q"][2]]);
  const elev = dirs[spec.view || "q"][1];
  const aim = () => {
    const d = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02;
    camera.position.set(center.x + Math.sin(azimuth) * d, center.y + elev * d, center.z + Math.cos(azimuth) * d);
    camera.lookAt(center);
  };

  el.innerHTML = "";
  el.append(r.domElement);
  const resize = () => {
    const w = el.clientWidth || 300, h = Math.min(Math.round(innerHeight * 0.42), 300);
    r.setSize(w, h, true); camera.aspect = w / h;
    // keep the whole figure in view on narrow screens too
    camera.fov = w / h < 1 ? 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(15)) / (w / h))) : 30;
    camera.updateProjectionMatrix(); aim();
  };
  resize();

  // drag sideways to turn the figure
  let dragX = null;
  const down = (e) => { dragX = e.clientX; r.domElement.setPointerCapture?.(e.pointerId); };
  const move = (e) => { if (dragX == null) return; azimuth -= (e.clientX - dragX) * 0.01; dragX = e.clientX; aim(); if (paused) draw(); };
  const up = () => { dragX = null; };
  r.domElement.addEventListener("pointerdown", down); r.domElement.addEventListener("pointermove", move);
  r.domElement.addEventListener("pointerup", up); r.domElement.addEventListener("pointercancel", up);

  const draw = () => { man.updateMatrixWorld(true); placeProps(props, bones); r.render(scene, camera); };
  let raf = 0, last = performance.now(), paused = still;
  mixer.setTime(still ? clip.duration * 0.5 : 0);
  const loop = (now) => { mixer.update(Math.min(0.1, (now - last) / 1000)); last = now; draw(); raf = requestAnimationFrame(loop); };
  if (still) draw(); else raf = requestAnimationFrame(loop);
  const playNow = () => { if (!paused) return; paused = false; last = performance.now(); raf = requestAnimationFrame(loop); };
  addEventListener("resize", resize);

  return {
    play: playNow,
    stop() {
      cancelAnimationFrame(raf); removeEventListener("resize", resize);
      r.domElement.removeEventListener("pointerdown", down); r.domElement.removeEventListener("pointermove", move);
      r.domElement.removeEventListener("pointerup", up); r.domElement.removeEventListener("pointercancel", up);
      mixer.stopAllAction(); mixer.uncacheRoot(man);
      scene.remove(man);
      scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    },
  };
}
