"""
Military standing-form models (cast=mil): the five standing forms (Kitsune, Behemoth, Ladon, Phoenix, Aspidochelone) as
real models from segmented Tripo meshes, in place of the code-built modules + standkit pieces.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P game/tools/blender/mil_stand_model.py -- <machine> prep
      decode (node meshopt) + import + first decimation per Tripo part, saves .work/round2/standmodels/<m>/prep.blend
      (heavy: ~4.9 M triangles, run alone)
  /Applications/Blender.app/Contents/MacOS/Blender -b -P game/tools/blender/mil_stand_model.py -- <machine> build
      from prep.blend: split fused parts face by face, frame, groups, pivots, final decimation, atlas, export
  /Applications/Blender.app/Contents/MacOS/Blender -b -P game/tools/blender/mil_stand_model.py -- <machine> ident
      scratch renders of the prep parts coloured by index (+ ident.json with each part's box), to fill the PART table

Same approach as tools/blender/titan_model.py (its node meshopt decoder and helpers are copied here; titan_model.py is
untouched). Source: art/concept/mythic/models/<m>/stand/<m>-stand-parts-meshopt.glb (read-only), picture
art/concept/mythic/battle/<m>-stand-mil-v1.png. Output: game/public/assets/play/mil/<m>-stand.glb + <m>-stand.json.

Frame (as titan-model.glb): metres, glTF +y up, +z forward, +x its own LEFT, soles on y = 0, x = 0 on the pelvis
mid-plane, z = 0 halfway between the soles. One uniform scale per machine: HEIGHT below = the height of its code-built
standing form (cam.ts MIL_STAND_H), so reach, camera and hit volumes stay valid.
Groups, one mesh each, origin at its joint, parented (glTF node translation = offset from the parent's pivot):
  pelvis (root) > torso > head, armL_upper > armL_fore, armR_upper > armR_fore;
  pelvis > legL_upper > legL_lower, legR_upper > legR_lower; plus each machine's extras (see MACHINES).
Fused parts are split FACE BY FACE (each face goes whole to the side its centre falls on: no new geometry, no caps).
"""
import bpy, json, math, os, subprocess, sys
import numpy as np

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
NODE = os.path.expanduser("~/.local/node/bin/node")
PREP_TRIS = 40000          # first pass per Tripo part (prep stage); the final budget is per group (TRIS)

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

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
M = args[0] if args else "kitsune"
STAGE = args[1] if len(args) > 1 else "build"
SRC = f"{ROOT}/art/concept/mythic/models/{M}/stand/{M}-stand-parts-meshopt.glb"
WORK = f"{ROOT}/.work/round2/standmodels/{M}"
DECODED = f"{WORK}/parts.glb"
PREP = f"{WORK}/prep.blend"
OUT_DIR = f"{ROOT}/game/public/assets/play/mil"
OUT = f"{OUT_DIR}/{M}-stand.glb"
OUT_JSON = f"{OUT_DIR}/{M}-stand.json"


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
    o.data.vertices.foreach_set("co", np.ascontiguousarray(co).ravel()); o.data.update()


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


def ident():
    """scratch: each part's box (ident.json) and renders coloured by index from four sides (ident-*.png), plus one
    solo render per part (iso/<i>-f|s|q.png); read them against the picture to fill the PART table"""
    import mathutils, colorsys
    bpy.ops.wm.open_mainfile(filepath=PREP)
    sc = bpy.context.scene
    objs = {int(o.name.rsplit("_", 1)[1]): o for o in sc.objects if o.type == "MESH"}
    allv = np.vstack([verts(o) for o in objs.values()])
    lo, hi = allv.min(0), allv.max(0); c = (lo + hi) / 2; ext = (hi - lo).max()
    info = {}
    for i, o in sorted(objs.items()):
        v = verts(o)
        info[i] = {"c": v.mean(0).round(3).tolist(), "lo": v.min(0).round(3).tolist(), "hi": v.max(0).round(3).tolist(),
                   "tris": tri_count(o), "src_tris": o.get("src_tris")}
        o.color = (*colorsys.hsv_to_rgb((i * 0.618) % 1, 0.75, 0.95), 1)
    json.dump({"lo": lo.tolist(), "hi": hi.tolist(), "parts": info}, open(f"{WORK}/ident.json", "w"), indent=1)
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"
    sc.render.resolution_x = 800; sc.render.resolution_y = 900
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"
    def shot(path, d, cc, scale):
        d = np.array(d, float); d /= np.linalg.norm(d)
        cam.location = (cc + d * ext * 3).tolist(); cam.data.ortho_scale = scale
        cam.rotation_euler = mathutils.Vector((-d).tolist()).to_track_quat("-Z", "Z").to_euler()
        sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    for mode in ("OBJECT", "TEXTURE"):
        sc.display.shading.color_type = mode
        for nm, d in {"px": (1, 0, 0), "nx": (-1, 0, 0), "py": (0, 1, 0), "ny": (0, -1, 0)}.items():
            shot(f"{WORK}/ident-{mode}-{nm}.png", d, c, ext * 1.1)
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x = 360; sc.render.resolution_y = 360
    os.makedirs(f"{WORK}/iso", exist_ok=True)
    for i, o in objs.items():
        for k, oo in objs.items(): oo.hide_render = k != i
        v = verts(o); cc = (v.min(0) + v.max(0)) / 2
        for vn, d in {"f": (1, 0, 0), "q": (0.7, 0.7, 0.3), "s": (0, 1, 0), "b": (-1, 0, 0)}.items():
            shot(f"{WORK}/iso/{i}-{vn}.png", d, cc, (v.max(0) - v.min(0)).max() * 1.2)
    print("IDENT_DONE")


# ---------------------------------------------------------------- per machine tables
# PART: Tripo part index -> group, or "split:<rule>" (face by face, see SPLIT). Source frame (Blender import of the Tripo
# GLB): +x front, +y the robot's LEFT, +z up, about 1 unit tall, centred on 0 (checked per machine on ident-*.png).
# HEIGHT: soles to the top of the model (m) = the code-built standing form's height (fxcam/cam.ts MIL_STAND_H).
BASE_PARENT = {"pelvis": None, "torso": "pelvis", "head": "torso", "armL_upper": "torso", "armL_fore": "armL_upper",
               "armR_upper": "torso", "armR_fore": "armR_upper", "legL_upper": "pelvis", "legL_lower": "legL_upper",
               "legR_upper": "pelvis", "legR_lower": "legR_upper"}
BASE_TRIS = {"torso": 5000, "head": 3000, "pelvis": 2000, "armL_upper": 2800, "armR_upper": 2800, "armL_fore": 2800,
             "armR_fore": 2800, "legL_upper": 2200, "legR_upper": 2200, "legL_lower": 2800, "legR_lower": 2800}
MACHINES = {
    # 20 parts, nothing fused across a joint (checked on iso/*.png against kitsune-stand-mil-v1.png): the shoulder wheels
    # and the triangular shoulder pods are part of the upper arms (3, 4), the calf wheels part of the shins (1, 2); the
    # left hip ball joint is its own part (17, rides the pelvis; the right one is inside the pelvis part 9). Eight
    # launcher tails (the picture's ninth, a middle one, did not come through): one `tail` group on the pelvis.
    "kitsune": {
        "HEIGHT": 11.8,
        "PART": {0: "torso", 1: "legL_lower", 2: "legR_lower", 3: "armR_upper", 4: "armL_upper", 5: "legR_upper",
                 6: "legL_upper", 7: "armR_fore", 8: "armL_fore", 9: "pelvis", 12: "head", 17: "pelvis",
                 10: "tail", 11: "tail", 13: "tail", 14: "tail", 15: "tail", 16: "tail", 18: "tail", 19: "tail"},
        "PARENT": {"tail": "pelvis"},
        "TRIS": {"tail": 5200},
        "SMALL": [10, 11, 13, 14, 15, 16, 18, 19, 17],   # 256 px atlas cells (the rest 512)
    },
    # 16 parts. FUSED: the small bull head sits inside the torso part 0 (between the two cab blocks): split face by face
    # (centre strip |y| < 0.055 above z 0.30, source units); the horns are their own parts (14, 15) and ride the head.
    # The long side tracks (8, 9) run from the hip past the knee: split at the knee (z -0.18), the upper half rides the
    # thigh, the lower the shin. The two back mortar stacks (1, 12) ride the torso (points `mortars`: [right, left]
    # muzzles, the order of the beh.mortar#0 / #1 modules the game fires from).
    "behemoth": {
        "HEIGHT": 11.0,
        "PART": {0: "split:head", 1: "torso", 12: "torso", 2: "legR_lower", 3: "legL_lower", 4: "armR_upper",
                 5: "armL_upper", 6: "armL_fore", 7: "armR_fore", 8: "split:trackR", 9: "split:trackL",
                 10: "legL_upper", 11: "legR_upper", 13: "pelvis", 14: "head", 15: "head"},
        "SPLIT": {
            "head": lambda f: np.where((np.abs(f[:, 1]) < 0.055) & (f[:, 2] > 0.30), "head", "torso"),
            "trackR": lambda f: np.where(f[:, 2] > -0.18, "legR_upper", "legR_lower"),
            "trackL": lambda f: np.where(f[:, 2] > -0.18, "legL_upper", "legL_lower"),
        },
        "TRIS": {"torso": 6500, "head": 2200},
        "SMALL": [14, 15, 13],
        "POINTS": {"mortars": lambda V, piv, P, PV: np.array([top_end(PV(12)), top_end(PV(1))])},
    },
    # 20 parts, MIRRORED (x -> -x): Tripo put the grab claw on the robot's left arm and the crane hook on its right,
    # the game's moves (and the code-built form) have the grab on the right arm (ar: jab, smash, grab + throw) and the
    # hook on the left (al: hook whips); so the table below names the mirrored sides (source +y parts -> R).
    # Nothing fused across a joint. The crane boom (2) runs forward over the head with its own hook block (13): one
    # `boom` group on the torso; the cable drum (9) and the exhaust (19) ride the torso, the visor (14) is the head.
    # The four outrigger feet (1, 15, 16, 17) and a small bracket (18) ride the shins.
    "ladon": {
        "HEIGHT": 12.0, "MIRROR": True,
        "PART": {0: "torso", 9: "torso", 19: "torso", 14: "head", 2: "boom", 13: "boom", 12: "pelvis",
                 8: "armR_upper", 5: "armR_fore", 10: "armL_upper", 11: "armL_fore",
                 7: "legR_upper", 6: "legL_upper", 4: "legR_lower", 3: "legL_lower",
                 1: "legR_lower", 17: "legR_lower", 18: "legR_lower", 15: "legL_lower", 16: "legL_lower"},
        "PARENT": {"boom": "torso"},
        "TRIS": {"boom": 3500, "torso": 5500, "head": 1200, "legL_lower": 3400, "legR_lower": 3400},
        "SMALL": [13, 14, 18, 19, 1, 15, 16, 17],
        "POINTS": {"jaw": lambda V, piv, P, PV: P["fistR"], "hook": lambda V, piv, P, PV: P["handL"],
                   "boomTip": lambda V, piv, P, PV: PV(13).mean(0)},
    },
    # 20 parts. FUSED: each arm (2 right, 3 left) is one part, shoulder + fan engine + upper arm + forearm + fist: split
    # face by face across its long axis (PCA of the part) at the elbow, 48 % of the way from the shoulder end. The four
    # rotor blades on the back (8, 10 left; 9, 11 right) and the two blades hanging by the torso (12 left, 15 right) are
    # the wings: `wingL` / `wingR` on the torso (Pose el / er flap them, as on the code-built form). Tail boom (1) =
    # `tail` on the pelvis. A small right knee plate (17) rides the right shin; shoulder bits (16, 18, 19) the torso.
    "phoenix": {
        "HEIGHT": 9.0,
        "PART": {0: "torso", 14: "head", 7: "pelvis", 2: "split:armR", 3: "split:armL", 13: "legR_upper",
                 6: "legL_upper", 4: "legR_lower", 5: "legL_lower", 17: "legR_lower", 1: "tail",
                 8: "wingL", 10: "wingL", 12: "wingL", 9: "wingR", 11: "wingR", 15: "wingR",
                 16: "torso", 18: "torso", 19: "torso"},
        "SPLIT": {"armR": lambda f: axis_split(f, "armR_upper", "armR_fore", 0.48),
                  "armL": lambda f: axis_split(f, "armL_upper", "armL_fore", 0.48)},
        "PARENT": {"wingL": "torso", "wingR": "torso", "tail": "pelvis"},
        "TRIS": {"wingL": 1800, "wingR": 1800, "tail": 2500, "torso": 5500},
        "SMALL": [16, 17, 18, 19, 12, 15, 8, 9, 10, 11],
    },
    # 29 parts. FUSED: the right leg is one part (2: thigh + shin + tread foot): split face by face at the knee
    # (z -0.195, where the left leg's own thigh 4 / shin 3 meet). The back shell (0) with its periscope tower (10), the
    # back fans and fins (13, 14, 16, 21), the back plate (15) and a right back bracket (18) = `shell` on the torso; the
    # round hull (1) = torso; the beaked head pushes out of its front (19, lens 28). Pauldron plates (8, 9) and shoulder
    # joints (22, 23) ride the upper arms (20 right, 6 left); the forearm shields (11, 12) the forearms (7, 5).
    # Pelvis = the crotch block (17) and the small hip / tail pieces behind it (24, 25, 26, 27).
    "aspidochelone": {
        "HEIGHT": 9.7,
        "PART": {1: "torso", 19: "head", 28: "head", 0: "shell", 10: "shell", 13: "shell", 14: "shell", 15: "shell",
                 16: "shell", 18: "shell", 21: "shell", 17: "pelvis", 24: "pelvis", 25: "pelvis", 26: "pelvis",
                 27: "pelvis", 2: "split:legR", 3: "legL_lower", 4: "legL_upper", 20: "armR_upper", 8: "armR_upper",
                 22: "armR_upper", 6: "armL_upper", 9: "armL_upper", 23: "armL_upper", 7: "armR_fore", 11: "armR_fore",
                 5: "armL_fore", 12: "armL_fore"},
        "SPLIT": {"legR": lambda f: np.where(f[:, 2] > -0.195, "legR_upper", "legR_lower")},
        "PARENT": {"shell": "torso"},
        "TRIS": {"shell": 6000, "torso": 4500, "head": 2200},
        "SMALL": [10, 13, 14, 15, 16, 18, 21, 22, 23, 24, 25, 26, 27, 28, 8, 9, 11, 12, 17],
    },
}
CFG = MACHINES.get(M, {})
PART = CFG.get("PART", {})
PARENT = {**BASE_PARENT, **CFG.get("PARENT", {})}
TRIS = {**BASE_TRIS, **CFG.get("TRIS", {})}
HEIGHT = CFG.get("HEIGHT", 10.0)
ATLAS = CFG.get("ATLAS", 2048)
# all five standing at once in a cast=mil fight must stay under the 600k triangle frame budget (shadow pass included):
# the group budgets below x 0.8 (about 28-30k per model)
TRI_K = 0.8


def face_centres(o):
    c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get("center", c); return c.reshape(-1, 3)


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


def split_labels(rule, o):
    f = face_centres(o)
    fn = CFG["SPLIT"][rule]
    return fn(f)


def cells(parts):
    """atlas cells (x, y, size) px: 512 cells row by row in a 4 x 4 grid, the SMALL parts four to a 512 cell"""
    small = [i for i in sorted(parts) if i in CFG.get("SMALL", [])]
    big = [i for i in sorted(parts) if i not in small]
    n512 = ATLAS // 512
    slots = [(x * 512, y * 512) for y in range(n512 - 1, -1, -1) for x in range(n512)]
    out = {}
    for i in big: out[i] = (*slots.pop(0), 512)
    while small:
        sx, sy = slots.pop(0)
        for k in range(4):
            if not small: break
            out[small.pop(0)] = (sx + (k % 2) * 256, sy + (k // 2) * 256, 256)
    return out


def tips(v, piv, frac=0.12, gap=0.35):
    """the far ends of a bundle of limbs / tubes from piv: points in the outer frac of the reach, clustered by angle"""
    d = v - piv; r = np.linalg.norm(d, axis=1)
    far = v[r > r.max() * (1 - frac) - 0.0]
    if len(far) == 0: return np.array([v.mean(0)])
    # cluster greedily by distance
    rest = far.copy(); out = []
    while len(rest):
        p = rest[0]; m = np.linalg.norm(rest - p, axis=1) < gap
        out.append(rest[m].mean(0)); rest = rest[~m]
    return np.array([p for p in out])


def axis_split(f, near, far, frac):
    """a fused limb split across its long axis (PCA of its face centres): the end nearer the body's mid-plane (|y|
    smaller, source frame) is `near`; faces past frac of the length go to `far`"""
    c = f.mean(0); _, _, vt = np.linalg.svd(f - c, full_matrices=False); ax = vt[0]
    t = (f - c) @ ax
    if np.abs(f[np.argmin(t), 1]) > np.abs(f[np.argmax(t), 1]): t = -t
    t = (t - t.min()) / (t.max() - t.min())
    return np.where(t < frac, near, far)


def top_end(v, r=0.45):
    """the mean of the points within r (m) of a part's highest point (a stack's muzzle)"""
    t = v[np.argmax(v[:, 2])]; return v[np.linalg.norm(v - t, axis=1) < r].mean(0)


def build():
    bpy.ops.wm.open_mainfile(filepath=PREP)
    parts = {int(o.name.rsplit("_", 1)[1]): o for o in bpy.context.scene.objects if o.type == "MESH"}
    assert sorted(parts) == sorted(PART), (sorted(parts), sorted(PART))

    # ---- atlas first (UVs per Tripo part), padded cells
    CELLS = cells(parts)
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
    aimg = bpy.data.images.new(f"{M}_stand_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(atlas.ravel()); aimg.file_format = "JPEG"
    mat = bpy.data.materials.new(f"{M}_stand"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])

    # ---- split / assign in the source frame
    pieces, src_part = {}, {}
    srcV = {i: verts(o) for i, o in parts.items() if not PART[i].startswith("split:")}   # per Tripo part (tail tips)
    for i, o in parts.items():
        o.data.materials.clear(); o.data.materials.append(mat)
        if not PART[i].startswith("split:"):
            pieces.setdefault(PART[i], []).append(o); src_part.setdefault(PART[i], []).append(i); continue
        lab = split_labels(PART[i][6:], o)
        for g in np.unique(lab):
            o2 = o.copy(); o2.data = o.data.copy(); bpy.context.scene.collection.objects.link(o2)
            keep_faces(o2, lab == g); pieces.setdefault(str(g), []).append(o2); src_part.setdefault(str(g), []).append(i)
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
    if CFG.get("MIRROR"):
        # mirrored left <-> right (x -> -x, faces flipped back outward): the PART table names the MIRRORED sides
        for o in objs.values():
            v = verts(o); v[:, 0] *= -1; set_verts(o, v); o.data.flip_normals()
        R = np.diag([-1.0, 1, 1]) @ R; shift = shift * np.array([-1.0, 1, 1])
    del allv

    # ---- decimate, clean normals
    rep = {"machine": M, "scale_m_per_tripo_unit": round(s, 4), "height_m": HEIGHT, "groups": {}, "points": {}}
    for g, o in objs.items():
        bpy.context.view_layer.objects.active = o
        if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
        t0 = decimate(o, int(TRIS[g] * TRI_K))
        o.data.set_sharp_from_angle(angle=math.radians(35))
        rep["groups"][g] = {"tripo_parts": sorted(src_part[g]), "prep_tris": t0, "tris": tri_count(o)}
    V = {g: verts(o) for g, o in objs.items()}

    # ---- pivots (origin at the joint): contact between child and parent
    piv = {"pelvis": (V["pelvis"].min(0) + V["pelvis"].max(0)) / 2}
    how = {"pelvis": "pelvis bbox centre"}
    for g in PARENT:
        if g == "pelvis": continue
        p, n, rr = contact(objs[g], objs[PARENT[g]], 0.15)
        piv[g] = p; how[g] = f"contact with {PARENT[g]} ({n} verts within {rr} m)"
    for g, fn in CFG.get("PIVOT", {}).items():
        piv[g] = fn(V, piv); how[g] = "machine rule (PIVOT)"
    rep["pivot_rule"] = how

    # ---- points (world, Blender frame)
    P = {}
    def low(v, frac): return v[v[:, 2] < v[:, 2].min() + frac]
    for side in "LR":
        f = low(V[f"leg{side}_lower"], 0.15); P[f"sole{side}"] = np.array([f[:, 0].mean(), f[:, 1].mean(), 0.0])
        fv = V[f"arm{side}_fore"]; d = np.linalg.norm(fv - piv[f"arm{side}_fore"], axis=1)
        hand = fv[d > d.max() * 0.8]; P[f"fist{side}"] = hand.mean(0); P[f"hand{side}"] = fv[np.argmax(d)]
    hv = V["head"]; P["head"] = (hv.min(0) + hv.max(0)) / 2
    front = hv[hv[:, 1] < np.percentile(hv[:, 1], 25)]
    P["eye"] = np.array([0.0, np.median(front[:, 1]), np.median(front[:, 2])])
    P["muzzle"] = hv[np.argmin(hv[:, 1])]
    tv = V["torso"]; P["chest"] = np.array([0.0, np.percentile(tv[:, 1], 10), (tv[:, 2].min() + tv[:, 2].max()) / 2])
    # first person: above the head's top, over its middle (the code-built forms' MIL_EYE rule: above and just behind the
    # striking limbs, riding the body)
    P["fpEye"] = np.array([0.0, P["head"][1] + 0.3, hv[:, 2].max() + 0.25])
    for g in [g for g in objs if g.startswith("tail")]:
        # one tip per Tripo part (each launcher tail is its own part): its far end from the tail pivot
        tl = []
        for i in src_part[g]:
            if i not in srcV: continue
            v = (srcV[i] @ R.T + shift) * s; d = np.linalg.norm(v - piv[g], axis=1)
            far = v[np.argmax(d)]; tl.append(v[np.linalg.norm(v - far, axis=1) < 0.5].mean(0))
        tl.sort(key=lambda p: p[0])
        P[f"{g}Tips"] = np.array(tl) if tl else tips(V[g], piv[g])
    PV = lambda i: (srcV[i] @ R.T + shift) * s
    for k, fn in CFG.get("POINTS", {}).items():
        P[k] = fn(V, piv, P, PV)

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
        rep["points"][k] = [gl(q) for q in p] if p.ndim == 2 else gl(p)

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=84, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    rep["tris"] = sum(p["tris"] for p in rep["groups"].values())
    rep["bytes"] = os.path.getsize(OUT)
    rep["frame"] = ("metres; glTF +y up, +z forward, +x its own LEFT; soles on y = 0; x = 0 on the pelvis mid-plane, "
                    "z = 0 halfway between the soles. Node translations are relative to the parent; 'pivot' and every "
                    "point are in the model (root) frame.")
    rep["source"] = f"art/concept/mythic/models/{M}/stand/{M}-stand-parts-meshopt.glb via game/tools/blender/mil_stand_model.py"
    with open(OUT_JSON, "w") as f: json.dump(rep, f, indent=1)
    print("MIL_STAND_MODEL", json.dumps({"machine": M, "tris": rep["tris"], "bytes": rep["bytes"]}))


if STAGE == "prep":
    prep()
elif STAGE == "ident":
    ident()
elif STAGE == "build":
    build()
