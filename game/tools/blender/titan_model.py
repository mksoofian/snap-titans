"""
TITAN model for the game (round 2, TITAN model).

  /Applications/Blender.app/Contents/MacOS/Blender -b -P game/tools/blender/titan_model.py -- prep    (decode + import +
      first decimation, saves .work/round2/titan-model/prep.blend; heavy: ~4.9 M triangles, run alone)
  /Applications/Blender.app/Contents/MacOS/Blender -b -P game/tools/blender/titan_model.py -- build   (from prep.blend:
      frame, groups, pivots, final decimation, atlas, export)
  (no argument = both, prep skipped when prep.blend is newer than the source)

Same approach as tools/blender/chimera_model.py (its node meshopt decoder is copied here, chimera_model.py untouched).
Source: art/concept/mythic/models/titan/tripo/titan-h35-parts-meshopt.glb (read-only; 21 parts, ~4.9 M triangles,
one base colour texture per part (+ normal / ORM maps, unused), EXT_meshopt_compression + quantised).
Picture: art/concept/mythic/battle/titan-form1-mil-v4.png.
Output: game/public/assets/play/titan-model.glb + titan-model.json. Scratch: .work/round2/titan-model/.
See the PART table below for which Tripo part became what (checked on part-highlight renders, sheet-*.png, iso*/).

Frame (as chimera-model.glb): metres, glTF +y up, +z forward (the giant faces +z), +x its own LEFT, soles on y = 0,
x = 0 on the pelvis mid-plane, z = 0 halfway between the soles. One uniform scale: 29 m from the soles to the rotor
blade tips (the fox ear tips are at ~26.4 m).
15 groups, one mesh each, origin at its joint, parented (glTF node translation = offset from the parent's pivot):
  pelvis (root) > torso > head, armR_upper > armR_fore, armL_upper > armL_fore > shield, rotorL, rotorR;
  pelvis > legL_upper > legL_lower, legR_upper > legR_lower, tailfan.
Fused in Tripo and split here FACE BY FACE (each face goes whole to one side, no new geometry, no caps): crane arm at
the elbow pistons, head from torso at the neck collar, fist + cannon from the shield (in front of its inner face),
left rotor pod (-> torso) from the left pauldron (-> armL_upper), right exhaust/ladder at the knee.
NOT separable: the left forearm is fused into the upper arm / elbow (part 10), so armL_fore = fist + rotary cannon and
pivots at the wrist; the rotor pods are fused with the shoulders/back (pods ride the torso, only the blades spin).
Points and pivots: titan-model.json (pivot rules in 'pivot_rule').
"""
import bpy, json, math, os, subprocess, sys
import numpy as np

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
SRC = f"{ROOT}/art/concept/mythic/models/titan/tripo/titan-h35-parts-meshopt.glb"
WORK = f"{ROOT}/.work/round2/titan-model"
DECODED = f"{WORK}/parts.glb"
PREP = f"{WORK}/prep.blend"
OUT = f"{ROOT}/game/public/assets/play/titan-model.glb"
OUT_JSON = f"{ROOT}/game/public/assets/play/titan-model.json"
NODE = os.path.expanduser("~/.local/node/bin/node")
HEIGHT = 29.0
ATLAS = 2048
PREP_TRIS = 60000          # first pass per Tripo part (prep stage), the final budget is per group below

DECODER = r"""
import fs from 'fs';
const [dec, inp, out] = process.argv.slice(2);
const { MeshoptDecoder } = await import(dec);
await MeshoptDecoder.ready;
const b = fs.readFileSync(inp);
let off = 12, j, bin;
while (off < b.length) {
  const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4);
  const chunk = b.subarray(off + 8, off + 8 + len);
  if (type === 0x4E4F534A) j = JSON.parse(chunk.toString()); else bin = chunk;
  off += 8 + len;
}
const parts = []; let size = 0; const pad = (n) => (n + 3) & ~3;
for (const bv of j.bufferViews) {
  const ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
  let data;
  if (ext) {
    const src = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
    data = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(data, ext.count, ext.byteStride, src, ext.mode, ext.filter);
    delete bv.extensions.EXT_meshopt_compression; if (!Object.keys(bv.extensions).length) delete bv.extensions;
  } else data = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  bv.buffer = 0; bv.byteOffset = size; bv.byteLength = data.length; parts.push(data); size = pad(size + data.length);
}
const nb = Buffer.alloc(size); let o = 0; for (const p of parts) { nb.set(p, o); o = pad(o + p.length); }
j.buffers = [{ byteLength: size }];
j.extensionsUsed = j.extensionsUsed.filter((e) => e !== 'EXT_meshopt_compression');
if (j.extensionsRequired) j.extensionsRequired = j.extensionsRequired.filter((e) => e !== 'EXT_meshopt_compression');
let js = Buffer.from(JSON.stringify(j)); const jp = pad(js.length); js = Buffer.concat([js, Buffer.alloc(jp - js.length, 0x20)]);
const head = Buffer.alloc(12); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jp + 8 + size, 8);
const ch = (len, t) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(t, 4); return h; };
fs.writeFileSync(out, Buffer.concat([head, ch(jp, 0x4E4F534A), js, ch(size, 0x004E4942), nb]));
"""


def decode():
    if os.path.exists(DECODED) and os.path.getmtime(DECODED) > os.path.getmtime(SRC):
        return
    os.makedirs(WORK, exist_ok=True)
    js = f"{WORK}/decode-meshopt.mjs"
    with open(js, "w") as f: f.write(DECODER)
    dec = f"file://{ROOT}/game/node_modules/meshoptimizer/meshopt_decoder.module.js"
    subprocess.run([NODE, "--max-old-space-size=3000", js, dec, SRC, DECODED], check=True)


def verts(o):
    co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def set_verts(o, co):
    o.data.vertices.foreach_set("co", co.ravel()); o.data.update()


def tri_count(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def decimate(o, target):
    t0 = tri_count(o)
    if t0 > target:
        bpy.context.view_layer.objects.active = o
        d = o.modifiers.new("dec", "DECIMATE"); d.ratio = target / t0
        bpy.ops.object.modifier_apply(modifier="dec")
    return t0


def prep():
    """decode, import, bake node transforms, first decimation per part, save prep.blend (meshes + base colour only)"""
    decode()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=DECODED)
    src = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH": continue
        idx = int(o.name.rsplit("_", 1)[1])
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
        src[idx] = decimate(o, PREP_TRIS)
        o["src_tris"] = src[idx]
        print("PREP part", idx, src[idx], "->", tri_count(o), flush=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    # keep only the base colour image per material; pack it so prep.blend is self-contained
    for m in bpy.data.materials:
        if not m.node_tree: continue
        for nd in m.node_tree.nodes:
            if nd.type == "BSDF_PRINCIPLED" and nd.inputs["Base Color"].links:
                img = nd.inputs["Base Color"].links[0].from_node.image
                if img and not img.packed_file: img.pack()
                m["base_image"] = img.name
    for img in list(bpy.data.images):
        if not any(m.get("base_image") == img.name for m in bpy.data.materials): bpy.data.images.remove(img)
    bpy.ops.wm.save_as_mainfile(filepath=PREP, compress=True)
    print("PREP_DONE", json.dumps(src))


# ---------------------------------------------------------------- build
# Tripo part -> group. A tuple means the part is split face by face (no new geometry: each face goes whole to the side
# its centre falls on) by the rule named in SPLITS. Source frame (Blender import): +x front, +y robot's LEFT, +z up,
# about 1 unit tall, centred on 0.
PART = {
    0: "split:crane",        # whole crane arm: shoulder block + boom + winch box + cable + hook (one Tripo part)
    1: "split:shield",       # shield + left fist + rotary cannon (one Tripo part)
    2: "legL_lower",         # left shin + dozer blade + tracks
    3: "legR_lower",         # right shin + dozer blade + tracks
    4: "split:torso",        # torso + fox head (one Tripo part)
    5: "tailfan",            # middle launcher tubes
    6: "split:podL",         # left rotor pod (engine) + left purple pauldron (one Tripo part)
    7: "tailfan",            # right launcher tubes
    8: "legR_upper",         # right thigh (red, cab windows) + knee horn
    9: "legL_upper",         # left thigh + knee horn
    10: "armL_upper",        # left upper arm + elbow (the forearm is hidden behind the fist / shield)
    11: "pelvis",            # pelvis / belt
    12: "rotorR",            # right rotor blades
    13: "torso",             # right rotor pod + the back bar across the shoulders
    14: "tailfan",           # left launcher tube
    15: "pelvis",            # left hip exhaust stack (behind the left hip)
    16: "split:legR",        # right hip exhaust + ladder running down the right leg
    17: "rotorL",            # left rotor blade
    18: "rotorL",            # left rotor blade
    19: "armL_upper",        # left pauldron inner plate
    20: "pelvis",            # small piston behind the left hip
}
PARENT = {"pelvis": None, "torso": "pelvis", "head": "torso", "armR_upper": "torso", "armR_fore": "armR_upper",
          "armL_upper": "torso", "armL_fore": "armL_upper", "shield": "armL_fore", "legL_upper": "pelvis",
          "legL_lower": "legL_upper", "legR_upper": "pelvis", "legR_lower": "legR_upper", "rotorL": "torso",
          "rotorR": "torso", "tailfan": "pelvis"}
TRIS = {"torso": 11000, "head": 5000, "pelvis": 2500, "armR_upper": 7000, "armR_fore": 6000, "armL_upper": 6000,
        "armL_fore": 4000, "shield": 4000, "legL_upper": 5000, "legL_lower": 7000, "legR_upper": 5000,
        "legR_lower": 7000, "rotorL": 1500, "rotorR": 1500, "tailfan": 6000}
NECK_Z = 0.295               # torso / head: the neck narrows from 0.2 to 0.1 wide here (source units)
CRANE_AX = (0.439, -0.289, -0.851)   # crane arm long axis (PCA, pointing down the arm), through CRANE_C
CRANE_C = (0.025, -0.28, 0.117)
CRANE_ELBOW_T = -0.02        # elbow: across the boom at the pistons between the upper block and the winch
SHIELD_D = 0.012             # faces more than this inside the shield's inner face, in the grip band, go to the fist / cannon
GRIP_Z = (-0.125, 0.14)      # the fist + cannon height band (the handle's end brackets above / below stay on the shield)
EYE_FRAC, EYE_DX = 0.41, 0.5   # eyes: fraction of the head's height, metres off its mid-line
KNEE_R_Z = -0.175            # right shin top (part 3 starts here): part 16's ladder below it rides the shin
# atlas cells (x, y, size) px, bottom-left origin, per Tripo part
CELLS = {4: (0, 1024, 1024), 0: (1024, 1536, 512), 1: (1536, 1536, 512), 2: (1024, 1024, 512), 3: (1536, 1024, 512),
         6: (0, 512, 512), 8: (512, 512, 512), 9: (1024, 512, 512), 10: (1536, 512, 512), 13: (0, 0, 512)}
for k, i in enumerate([5, 7, 11, 12, 14, 15, 16, 17, 18, 19, 20]):
    CELLS[i] = (512 + (k % 6) * 256, (k // 6) * 256, 256)


def face_centres(o):
    c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get("center", c); return c.reshape(-1, 3)


def shield_plane(o):
    """the shield slab's plane from its top and bottom thirds (no fist / cannon there); normal toward the body"""
    v = verts(o); s = v[(v[:, 2] > 0.2) | (v[:, 2] < -0.2)]
    c = s.mean(0); _, _, vt = np.linalg.svd(s - c, full_matrices=False); n = vt[2]
    if n[1] > 0: n = -n                                   # toward -y (the body; the shield is on the left, +y)
    d = (s - c) @ n
    return c + n * np.percentile(d, 95), n                  # a point on the inner face (95 %: skips the bracket studs)


def labels(part, o, ctx):
    rule = PART[part][6:]
    f = face_centres(o)
    if rule == "torso":
        return np.where(f[:, 2] > NECK_Z, "head", "torso")
    if rule == "crane":
        t = (f - np.array(CRANE_C)) @ np.array(CRANE_AX)
        return np.where(t < CRANE_ELBOW_T, "armR_upper", "armR_fore")
    if rule == "shield":
        p, n = ctx["shield_plane"]
        fist = ((f - p) @ n > SHIELD_D) & (f[:, 2] > GRIP_Z[0]) & (f[:, 2] < GRIP_Z[1])
        return np.where(fist, "armL_fore", "shield")
    if rule == "podL":   # the engine pod sits higher and further back than the pauldron
        return np.where((f[:, 2] > 0.29) | ((f[:, 0] < -0.08) & (f[:, 2] > 0.27)), "torso", "armL_upper")
    if rule == "legR":
        return np.where(f[:, 2] < KNEE_R_Z, "legR_lower", "legR_upper")
    raise ValueError(rule)


def keep_faces(o, mask):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~mask)[0]], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose: bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(o.data); bm.free(); o.data.update()


def contact(child, parent, r):
    """mean of the child's vertices within r of the parent's (the joint); grows r until there are some"""
    from mathutils import kdtree
    pv = verts(parent); kd = kdtree.KDTree(len(pv))
    for i, p in enumerate(pv): kd.insert(p, i)
    kd.balance()
    cv = verts(child)
    for rr in (r, r * 2, r * 4, r * 8):
        hit = np.array([kd.find(p)[2] < rr for p in cv])
        if hit.sum() >= 20: return cv[hit].mean(0), int(hit.sum()), rr
    return cv.mean(0), 0, None


def gl(p):  # Blender (x left, -y forward, z up) -> glTF (x left, y up, z forward)
    return [round(float(p[0]), 3), round(float(p[2]), 3), round(float(-p[1]), 3)]


def build():
    bpy.ops.wm.open_mainfile(filepath=PREP)
    parts = {int(o.name.rsplit("_", 1)[1]): o for o in bpy.context.scene.objects if o.type == "MESH"}
    assert sorted(parts) == list(range(21)), sorted(parts)

    # ---- atlas first (UVs per Tripo part), padded cells
    atlas = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32); atlas[..., 3] = 1
    for i, o in parts.items():
        img = bpy.data.images[o.data.materials[0]["base_image"]]
        x0, y0, n = CELLS[i]; pad = 2 if n <= 256 else 4
        im = img.copy(); im.scale(n, n)
        px = np.empty(n * n * 4, dtype=np.float32); im.pixels.foreach_get(px)
        atlas[y0:y0 + n, x0:x0 + n] = px.reshape(n, n, 4); bpy.data.images.remove(im)
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, dtype=np.float32); uv.foreach_get("uv", a); a = np.clip(a.reshape(-1, 2), 0, 1)
        a[:, 0] = (x0 + pad + a[:, 0] * (n - 2 * pad)) / ATLAS; a[:, 1] = (y0 + pad + a[:, 1] * (n - 2 * pad)) / ATLAS
        uv.foreach_set("uv", a.ravel())
    aimg = bpy.data.images.new("titan_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(atlas.ravel()); aimg.file_format = "JPEG"
    mat = bpy.data.materials.new("titan_model"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])

    # ---- split / assign in the source frame
    ctx = {"shield_plane": shield_plane(parts[1])}
    pieces = {}
    for i, o in parts.items():
        o.data.materials.clear(); o.data.materials.append(mat)
        if not PART[i].startswith("split:"):
            pieces.setdefault(PART[i], []).append(o); continue
        lab = labels(i, o, ctx)
        for g in np.unique(lab):
            o2 = o.copy(); o2.data = o.data.copy(); bpy.context.scene.collection.objects.link(o2)
            keep_faces(o2, lab == g); pieces.setdefault(str(g), []).append(o2)
            print("SPLIT", i, g, int((lab == g).sum()), flush=True)
        bpy.data.objects.remove(o)
    objs = {}
    for g, os_ in pieces.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in os_: o.select_set(True)
        bpy.context.view_layer.objects.active = os_[0]
        if len(os_) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active; o.name = g; o.data.name = g; objs[g] = o
    assert set(objs) == set(PARENT), set(objs) ^ set(PARENT)
    src_part = {g: sorted(i for i in parts if PART[i] == g or (PART[i].startswith("split:") and g in SPLIT_GROUPS[PART[i][6:]]))
                for g in objs}

    # ---- frame: source (+x front, +y left) -> Blender export frame (+x left, -y front); metres; soles on 0
    R = np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]], float)
    allv = np.vstack([verts(o) for o in objs.values()]) @ R.T
    s = HEIGHT / (allv[:, 2].max() - allv[:, 2].min())
    pel = verts(objs["pelvis"]) @ R.T
    feet = [verts(objs[g]) @ R.T for g in ("legL_lower", "legR_lower")]
    feet = [f[f[:, 2] < f[:, 2].min() + 0.03] for f in feet]
    shift = np.array([-(pel[:, 0].min() + pel[:, 0].max()) / 2, -(feet[0][:, 1].mean() + feet[1][:, 1].mean()) / 2,
                      -allv[:, 2].min()])
    for o in objs.values(): set_verts(o, (verts(o) @ R.T + shift) * s)
    sp, sn = ctx["shield_plane"]; sp = (R @ sp + shift) * s; sn = R @ sn
    del allv

    # ---- decimate, clean normals
    rep = {"scale_m_per_tripo_unit": round(s, 4), "height_m": HEIGHT, "groups": {}, "points": {}}
    for g, o in objs.items():
        bpy.context.view_layer.objects.active = o
        if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
        t0 = decimate(o, TRIS[g])
        o.data.set_sharp_from_angle(angle=math.radians(35))
        rep["groups"][g] = {"tripo_parts": src_part[g], "prep_tris": t0, "tris": tri_count(o)}
    V = {g: verts(o) for g, o in objs.items()}

    # ---- points (world, Blender frame) measured before the pivots move the origins
    P = {}
    def low(v, frac): return v[v[:, 2] < v[:, 2].min() + frac]
    for side, g in (("L", "legL_lower"), ("R", "legR_lower")):
        f = low(V[g], 0.15); P[f"sole{side}"] = np.array([f[:, 0].mean(), f[:, 1].mean(), 0.0])
    hk = V["armR_fore"]; P["hookTip"] = hk[np.argmin(hk[:, 2])]
    hb = low(hk, 1.2); P["hook"] = hb.mean(0)
    # rotor hubs: blades' plane normal = spin axis; hub = the blades' inner ends (closest to the mid-plane x = 0)
    for side, g in (("L", "rotorL"), ("R", "rotorR")):
        v = V[g]; c = v.mean(0); _, _, vt = np.linalg.svd(v - c, full_matrices=False); ax = vt[2]
        if ax[2] < 0: ax = -ax
        inner = v[np.abs(v[:, 0]) < np.abs(v[:, 0]).min() + 0.6]
        hub = inner.mean(0)
        P[f"rotorHub{side}"] = hub; P[f"rotorAxis{side}"] = ax
    # head: the fox mask has no separate eye geometry or bright eye texels left after decimation, so the eyes are placed
    # geometrically (checked by eye on a textured close-up, .work/round2/titan-model/pts-head*.png): 41 % up the head,
    # 0.5 m either side of its mid-line, on the front surface of the mask
    hv = V["head"]; P["head"] = (hv.min(0) + hv.max(0)) / 2
    front = hv[hv[:, 1] < np.percentile(hv[:, 1], 30)]; mx = np.median(front[:, 0])
    ey = hv[:, 2].min() + EYE_FRAC * (hv[:, 2].max() - hv[:, 2].min())
    eyes = []
    for dx in (EYE_DX, -EYE_DX):
        near = hv[(np.abs(hv[:, 0] - (mx + dx)) < 0.25) & (np.abs(hv[:, 2] - ey) < 0.25)]
        eyes.append(near[np.argmin(near[:, 1])] if len(near) else np.array([mx + dx, hv[:, 1].min(), ey]))
    P["eyes"] = np.array(eyes)                                     # [left, right]
    P["muzzle"] = hv[np.argmin(hv[:, 1])]                          # the mask's most forward point (chin / muzzle tip)
    # shield face centre (outer face) and its outward normal
    shv = V["shield"]; c = (shv.min(0) + shv.max(0)) / 2
    P["shieldCentre"] = c; P["shieldOut"] = -sn
    # cannon muzzle: the lower part of armL_fore (below the fist), its most forward ring
    fv = V["armL_fore"]; zc = np.median(fv[:, 2])
    cannon = fv[fv[:, 2] < zc - 0.3 * (fv[:, 2].max() - fv[:, 2].min()) / 2]
    if len(cannon) < 50: cannon = fv
    P["cannonMuzzle"] = cannon[cannon[:, 1] < cannon[:, 1].min() + 0.25].mean(0)
    P["fistL"] = fv[fv[:, 2] > zc].mean(0)
    # tail fan tube tips (lowest ends)
    tv = V["tailfan"]; P["tailfanTips"] = tube_tips(tv)

    # ---- pivots (origin at the joint): contact between child and parent, special cases below
    piv = {"pelvis": (V["pelvis"].min(0) + V["pelvis"].max(0)) / 2}
    how = {"pelvis": "pelvis bbox centre"}
    for g in ("torso", "head", "armR_upper", "armR_fore", "armL_upper", "armL_fore", "shield", "legL_upper",
              "legL_lower", "legR_upper", "legR_lower", "tailfan"):
        p, n, rr = contact(objs[g], objs[PARENT[g]], 0.15)
        piv[g] = p; how[g] = f"contact with {PARENT[g]} ({n} verts within {rr} m)"
    for side in "LR":
        piv[f"rotor{side}"] = P[f"rotorHub{side}"]; how[f"rotor{side}"] = "rotor hub (blade roots), axis = blade plane normal"
    rep["pivot_rule"] = how

    # ---- origins + hierarchy
    for g, o in objs.items():
        set_verts(o, V[g] - piv[g]); o.location = piv[g].tolist()
    for g, o in objs.items():
        if PARENT[g]:
            o.parent = objs[PARENT[g]]; o.matrix_parent_inverse.identity()
            o.location = (piv[g] - piv[PARENT[g]]).tolist()
    bpy.context.view_layer.update()
    for g, o in objs.items():
        v = V[g]
        rep["groups"][g].update({"parent": PARENT[g], "pivot": gl(piv[g]), "local": gl(np.array(o.location)),
                                 "min": gl(np.array([v[:, 0].min(), v[:, 1].max(), v[:, 2].min()])),
                                 "max": gl(np.array([v[:, 0].max(), v[:, 1].min(), v[:, 2].max()]))})
    for k, p in P.items():
        p = np.asarray(p)
        rep["points"][k] = [gl(q) for q in p] if p.ndim == 2 else (gl(p) if "Axis" not in k and "Out" not in k else gl(p))

    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=86, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    rep["tris"] = sum(p["tris"] for p in rep["groups"].values())
    rep["bytes"] = os.path.getsize(OUT)
    rep["frame"] = ("metres; glTF +y up, +z forward (the giant faces +z), +x its own LEFT; soles on y = 0; x = 0 on the "
                    "pelvis mid-plane, z = 0 halfway between the soles. Node translations are relative to the parent; "
                    "'pivot' and every point are in the model (root) frame.")
    rep["source"] = "art/concept/mythic/models/titan/tripo/titan-h35-parts-meshopt.glb via game/tools/blender/titan_model.py"
    with open(OUT_JSON, "w") as f: json.dump(rep, f, indent=1)
    print("TITAN_MODEL", json.dumps({"tris": rep["tris"], "bytes": rep["bytes"]}))


SPLIT_GROUPS = {"crane": ("armR_upper", "armR_fore"), "shield": ("shield", "armL_fore"), "torso": ("torso", "head"),
                "podL": ("torso", "armL_upper"), "legR": ("legR_upper", "legR_lower")}


def tube_tips(v):
    """the launcher tubes' lower ends: points within 1.2 m of each local low, clustered along x"""
    lo = v[v[:, 2] < v[:, 2].min() + 2.5]
    order = np.argsort(lo[:, 0]); xs = lo[order, 0]
    cuts = np.nonzero(np.diff(xs) > 0.25)[0] + 1
    tips = []
    for grp in np.split(order, cuts):
        g = lo[grp]
        if len(g) < 10: continue
        tips.append(g[g[:, 2] < g[:, 2].min() + 0.6].mean(0))
    return np.array(tips)


args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if "prep" in args or (not args and not (os.path.exists(PREP) and os.path.getmtime(PREP) > os.path.getmtime(SRC))):
    prep()
if "build" in args or not args:
    build()
