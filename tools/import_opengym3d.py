#!/usr/bin/env python3
"""Turn the OpenGym3D exercise pack (MIT, github.com/rickmzr/opengym3d) into small app assets.

Every pack .glb carries the same human mesh; only the animation and the muscle colours differ.
So we write the body once (3d/body.glb, no animations) and one small JSON per exercise:
  bone tracks that actually move (int16 quaternions / positions, base64) + muscle-colour indices.

usage: python3 tools/import_opengym3d.py <pack/models dir> <out dir>
"""
import base64, json, struct, sys, os, array, math

IDS = ["bicep_curl", "hammer_curl", "calf_raise", "front_raise", "lateral_raise", "deadlift",
       "romanian_deadlift", "squat", "sumo_squat", "push_up", "plank", "wall_sit",
       "overhead_tricep_extension", "superman"]
STEP = 2  # keep every 2nd frame (30 fps -> 15 fps); the player interpolates between them

def read_glb(path):
    b = open(path, "rb").read()
    jl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bl = struct.unpack("<I", b[20 + jl:24 + jl])[0]
    return j, b[28 + jl:28 + jl + bl]

NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
FMT = {5126: "f", 5121: "B", 5123: "H", 5125: "I", 5120: "b", 5122: "h"}

def acc_data(j, binary, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]
    n = NCOMP[a["type"]]; fmt = FMT[a["componentType"]]; size = struct.calcsize(fmt)
    stride = bv.get("byteStride") or n * size
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    out = []
    for k in range(a["count"]):
        out.append(struct.unpack_from("<" + fmt * n, binary, off + k * stride))
    return out

def acc_full(j, binary, i):
    """Accessor values including sparse ones (as used by morph targets)."""
    a = j["accessors"][i]; n = NCOMP[a["type"]]
    vals = [list(v) for v in acc_data(j, binary, i)] if "bufferView" in a else [[0.0] * n for _ in range(a["count"])]
    sp = a.get("sparse")
    if sp:
        ia, va = sp["indices"], sp["values"]
        ib, vb = j["bufferViews"][ia["bufferView"]], j["bufferViews"][va["bufferView"]]
        ifmt = FMT[ia["componentType"]]
        idx = struct.unpack_from("<" + ifmt * sp["count"], binary, ib.get("byteOffset", 0) + ia.get("byteOffset", 0))
        v = struct.unpack_from("<" + "f" * n * sp["count"], binary, vb.get("byteOffset", 0) + va.get("byteOffset", 0))
        for k, vi in enumerate(idx): vals[vi] = list(v[k * n:(k + 1) * n])
    return vals

def b64(values, fmt):
    return base64.b64encode(array.array(fmt, values).tobytes()).decode()

def write_body(j, binary, out):
    """Copy of the GLB without animations or UVs, with neutral vertex colours."""
    j = json.loads(json.dumps(j))
    j.pop("animations", None)
    prim = j["meshes"][0]["primitives"][0]
    prim["attributes"].pop("TEXCOORD_0", None)
    # bake the body-shape morph targets (constant weights in every pack file) into the base mesh
    baked = {}
    weights = j["meshes"][0].get("weights", [])
    for attr in ("POSITION", "NORMAL"):
        base = acc_full(j, binary, prim["attributes"][attr])
        for w, t in zip(weights, prim.get("targets", [])):
            if attr in t and w:
                for v, d in zip(base, acc_full(j, binary, t[attr])):
                    for k in range(3): v[k] += w * d[k]
        if attr == "NORMAL":
            for v in base:
                l = math.sqrt(sum(x * x for x in v)) or 1
                for k in range(3): v[k] /= l
        baked[prim["attributes"][attr]] = struct.pack("<" + "f" * 3 * len(base), *[x for v in base for x in v])
    prim.pop("targets", None); j["meshes"][0].pop("weights", None); j["meshes"][0].pop("extras", None)
    # collect the accessors still used, then rebuild one tightly packed buffer
    used = set(prim["attributes"].values()) | {prim["indices"]} if "indices" in prim else set(prim["attributes"].values())
    for t in prim.get("targets", []): used |= set(t.values())
    for s in j.get("skins", []): used.add(s["inverseBindMatrices"])
    used = sorted(used)
    remap = {old: new for new, old in enumerate(used)}
    accs, views, blob = [], [], bytearray()
    color_acc = prim["attributes"]["COLOR_0"]
    for old in used:
        a = dict(j["accessors"][old]); bv = j["bufferViews"][a["bufferView"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        n = NCOMP[a["type"]] * struct.calcsize(FMT[a["componentType"]])
        stride = bv.get("byteStride") or n
        data = b"".join(binary[start + k * stride:start + k * stride + n] for k in range(a["count"]))
        if old in baked:
            data = baked[old]
            if a["type"] == "VEC3" and "POSITION" == next(k for k, v in prim["attributes"].items() if v == old):
                xs = [struct.unpack_from("<fff", data, 12 * k) for k in range(a["count"])]
                a["min"] = [min(v[k] for v in xs) for k in range(3)]; a["max"] = [max(v[k] for v in xs) for k in range(3)]
        if old == color_acc:   # neutral skin tone; the app paints muscles per exercise
            data = struct.pack("<" + "f" * 4 * a["count"], *([0.82, 0.82, 0.84, 1.0] * a["count"]))
        while len(blob) % 4: blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        if bv.get("target"): views[-1]["target"] = bv["target"]
        blob += data
        a["bufferView"] = len(views) - 1; a.pop("byteOffset", None)
        accs.append(a)
    for k, v in prim["attributes"].items(): prim["attributes"][k] = remap[v]
    if "indices" in prim: prim["indices"] = remap[prim["indices"]]
    for t in prim.get("targets", []):
        for k, v in t.items(): t[k] = remap[v]
    for s in j.get("skins", []): s["inverseBindMatrices"] = remap[s["inverseBindMatrices"]]
    j["accessors"], j["bufferViews"] = accs, views
    while len(blob) % 4: blob.append(0)
    j["buffers"] = [{"byteLength": len(blob)}]
    js = json.dumps(j, separators=(",", ":")).encode()
    while len(js) % 4: js += b" "
    total = 12 + 8 + len(js) + 8 + len(blob)
    with open(out, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(blob), 0x004E4942)); f.write(blob)
    return os.path.getsize(out)

def sample(t, vals, at):
    """Value at time `at` from keyframes (linear; quaternions normalised afterwards)."""
    if at <= t[0]: return list(vals[0])
    if at >= t[-1]: return list(vals[-1])
    k = next(i for i in range(1, len(t)) if t[i] >= at)
    u = (at - t[k - 1]) / ((t[k] - t[k - 1]) or 1)
    a, b = vals[k - 1], vals[k]
    if len(a) == 4 and sum(x * y for x, y in zip(a, b)) < 0: b = [-x for x in b]
    v = [x + (y - x) * u for x, y in zip(a, b)]
    if len(v) == 4:
        l = math.sqrt(sum(x * x for x in v)) or 1; v = [x / l for x in v]
    return v

def motion(j, binary):
    nodes = j["nodes"]
    anim = next(a for a in j["animations"] if a["name"].endswith(".rig"))
    # one shared timeline: the densest sampler, thinned to every STEP-th frame
    longest = max((acc_data(j, binary, s["input"]) for s in anim["samplers"]), key=len)
    full = [v[0] for v in longest]
    idx = list(range(0, len(full), STEP))
    if idx[-1] != len(full) - 1: idx.append(len(full) - 1)
    times = [full[i] for i in idx]
    tracks = []
    for ch in anim["channels"]:
        path = ch["target"]["path"]
        if path == "scale": continue
        node = nodes[ch["target"]["node"]]
        s = anim["samplers"][ch["sampler"]]
        t = [v[0] for v in acc_data(j, binary, s["input"])]
        vals = [sample(t, acc_data(j, binary, s["output"]), at) for at in times]
        rest = node.get("rotation", [0, 0, 0, 1]) if path == "rotation" else node.get("translation", [0, 0, 0])
        if path == "rotation":   # keep quaternions in one hemisphere so interpolation takes the short way
            fixed = []
            for q in vals:
                if fixed and sum(a * b for a, b in zip(q, fixed[-1])) < 0: q = tuple(-x for x in q)
                fixed.append(q)
            vals = fixed
        moving = any(max(abs(v[k] - vals[0][k]) for v in vals) > 1e-3 for k in range(len(rest)))
        at_rest = all(abs(vals[0][k] - rest[k]) < 1e-3 for k in range(len(rest))) or \
            (path == "rotation" and all(abs(vals[0][k] + rest[k]) < 1e-3 for k in range(4)))
        if not moving and at_rest: continue
        if not moving: vals = vals[:1]
        if path == "rotation":
            flat = [max(-32767, min(32767, round(x * 32767))) for v in vals for x in v]
        else:
            flat = [max(-32767, min(32767, round(x * 10000))) for v in vals for x in v]
        tracks.append({"bone": node["name"], "p": "q" if path == "rotation" else "t", "d": b64(flat, "h")})
    return {"fps": round(1 / (times[1] - times[0]), 2), "dur": round(times[-1], 3), "times": [round(x, 4) for x in times], "tracks": tracks}

def colours(j, binary):
    prim = j["meshes"][0]["primitives"][0]
    cols = acc_data(j, binary, prim["attributes"]["COLOR_0"])
    palette, idx = [], []
    for c in cols:
        key = tuple(round(x, 3) for x in c[:3])
        if key not in palette: palette.append(key)
        idx.append(palette.index(key))
    # run-length encode: [value, count, value, count, ...]
    rle, prev, n = [], idx[0], 0
    for v in idx:
        if v == prev and n < 65535: n += 1
        else: rle += [prev, n]; prev, n = v, 1
    rle += [prev, n]
    return {"palette": palette, "rle": b64(rle, "H")}

def main(src, out):
    os.makedirs(os.path.join(out, "motions"), exist_ok=True)
    j, binary = read_glb(os.path.join(src, IDS[0] + ".glb"))
    print("body.glb", write_body(j, binary, os.path.join(out, "body.glb")) // 1024, "KB")
    for i in IDS:
        j, binary = read_glb(os.path.join(src, i + ".glb"))
        data = {"id": i, **motion(j, binary), "colors": colours(j, binary)}
        path = os.path.join(out, "motions", i + ".json")
        with open(path, "w") as f: json.dump(data, f, separators=(",", ":"))
        print(i.ljust(28), len(data["tracks"]), "tracks", len(data["colors"]["palette"]), "colours", os.path.getsize(path) // 1024, "KB")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
