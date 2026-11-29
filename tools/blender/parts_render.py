"""
parts_render: eye-check renders for a cut machine (Workbench, texture colours, object outlines).
  Blender -b --python tools/blender/parts_render.py -- <id> <parts.glb> <outdir>
Writes <outdir>/<id>-assembled.png (whole model left, modules at their vehicle placements right, chase-camera-ish
three-quarter view), <id>-side.png (same, side), <id>-sheet.png (each module alone in its piece frame with its box).
"""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
import parts_lib as L

mid, glb, outdir = sys.argv[sys.argv.index("--") + 1:][:3]
os.makedirs(outdir, exist_ok=True)
boxes = {b["node"]: b for b in L.load_boxes(mid)["modules"]}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def g2b(p):  # game (x, y up, z fwd) -> Blender (x, -z, y)
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)


def b2g(p):
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)


def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == "MESH":
            mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for o in [o for o in new if o.type != "MESH"]: bpy.data.objects.remove(o)
    return [o for o in new if o.name in bpy.data.objects and o.type == "MESH"]


def bake(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def setv(o, fn):
    me = o.data
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    me.vertices.foreach_set("co", fn(co).ravel()); me.update()


def key_of(name):
    for k in sorted(boxes, key=len, reverse=True):
        if name.startswith(k): return k
    return None


def box_wire(b, off_b, place=True, name="box"):
    """wire cube of the main box: in the vehicle placement (place) or in the piece frame"""
    h = np.array(b["size"]) / 2
    cs = np.array([[sx, sy, sz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]) * h
    if place:
        R, t = L.module_frames(b); cs = cs @ R.T + t
    vb = g2b(cs) + off_b
    edges = [(i, j) for i in range(8) for j in range(i + 1, 8) if bin(i ^ j).count("1") == 1]
    me = bpy.data.meshes.new(name); me.from_pydata(vb.tolist(), edges, []); me.update()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob


def setup(cam_loc, look, ortho=None, res=(1600, 900)):
    for o in [o for o in bpy.data.objects if o.type == "CAMERA"]: bpy.data.objects.remove(o)
    cd = bpy.data.cameras.new("cam")
    if ortho: cd.type = "ORTHO"; cd.ortho_scale = ortho
    else: cd.lens = 40
    cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam)
    cam.location = cam_loc
    d = Vector(look) - Vector(cam_loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_object_outline = True; sh.object_outline_color = (0, 0, 0)
    sh.show_cavity = False; sh.background_type = "VIEWPORT"
    sc.display.shading.background_color = (0.78, 0.8, 0.83) if hasattr(sh, "background_color") else None
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.color = (0.72, 0.75, 0.79)


def shot(path):
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


# whole model, left
whole = imp(f"{L.ROOT}/game/public/assets/play/{mid}-whole.glb")
for o in whole: bake(o)
fs = json.load(open(L.WHOLE))[mid]["size_m"]
GAP = max(fs[0], 4) + 3.0
for o in whole: setv(o, lambda c: c + np.array([-GAP / 2, 0, 0]))
# parts, right, assembled at their vehicle placements
parts = imp(glb)
for o in parts: bake(o)
info = []
for o in parts:
    k = key_of(o.name)
    b = boxes[k]
    R, t = L.module_frames(b)
    setv(o, lambda c, R=R, t=t: g2b(b2g(c) @ R.T + t) + np.array([GAP / 2, 0, 0]))
    info.append((o, k))
wires = [box_wire(boxes[k], np.array([GAP / 2, 0, 0]), name=f"w_{k}") for k in boxes]
L_ = fs[2]
setup((GAP * 0.9 + L_ * 0.4, -L_ * 1.5 - GAP * 0.6, L_ * 0.75), (0, 0, fs[1] * 0.35))
shot(f"{outdir}/{mid}-assembled.png")
for w in wires: w.hide_render = True
setup((GAP * 0.9 + L_ * 0.4, -L_ * 1.5 - GAP * 0.6, L_ * 0.75), (0, 0, fs[1] * 0.35))
shot(f"{outdir}/{mid}-assembled-clean.png")
setup((0, L_ * 2.6 + GAP, fs[1] * 0.5), (0, 0, fs[1] * 0.45), ortho=GAP + L_ * 1.25)  # side: forward is -Y in Blender, camera on +Y looks at the right flank? left
shot(f"{outdir}/{mid}-side.png")
# contact sheet: each module alone in its piece frame, with its box, in a row-wrapped grid
for o in whole + parts: o.hide_render = True
for w in wires: bpy.data.objects.remove(w)
cells = []
keys = list(boxes)
for k in keys:
    objs = [o for o, kk in info if kk == k]
    b = boxes[k]
    cells.append((k, objs, b))
ncol = 5 if len(cells) > 6 else 3
cw = max(max(b["size"][0], b["size"][2]) for _, _, b in cells) + 2.0
rh = max(b["size"][1] for _, _, b in cells) + 2.5
for i, (k, objs, b) in enumerate(cells):
    col, row = i % ncol, i // ncol
    off = np.array([col * cw, 0, -row * rh * 1.0])
    for o in objs:
        R, t = L.module_frames(b)
        cp = o.copy(); cp.data = o.data.copy(); sc.collection.objects.link(cp); cp.hide_render = False
        # back to the piece frame, then laid out (piece axes: x right, y up, z forward -> Blender)
        setv(cp, lambda c, R=R, t=t, off=off: g2b((b2g(c - np.array([GAP / 2, 0, 0])) - t) @ R) + off)
    box_wire(b, off, place=False, name=f"s_{k}")
    tx = bpy.data.curves.new(f"t_{k}", "FONT"); tx.body = k; tx.size = 0.45
    to = bpy.data.objects.new(f"t_{k}", tx); sc.collection.objects.link(to)
    to.location = (off[0] - b["size"][0] / 2, off[1], off[2] - b["size"][1] / 2 - 1.0); to.rotation_euler = (math.pi / 2, 0, 0)
nrow = (len(cells) + ncol - 1) // ncol
cx = (ncol - 1) * cw / 2; cz = -(nrow - 1) * rh / 2
setup((cx + 0.5 * cw, -60, cz + 25), (cx, 0, cz), ortho=max(ncol * cw, nrow * rh * 16 / 9) * 1.05)
shot(f"{outdir}/{mid}-sheet.png")
print("RENDERED", mid, outdir)

# segmentation, exploded: the cut parts at their ORIGINAL places on the whole model (before any fit), pushed apart
segp = f"{L.SCRATCH}/{mid}-seg.glb"
if os.path.exists(segp):
    for o in list(bpy.data.objects):
        if o.type in ("MESH", "FONT"): o.hide_render = True
    segs = imp(segp)
    for o in segs: bake(o)
    for o in segs:
        k = key_of(o.name[4:]) if o.name.startswith("seg_") else key_of(o.name)
        b = boxes[k]
        R, t = L.module_frames(b)
        g = b2g(np.array([v.co[:] for v in o.data.vertices])) @ R.T + t
        c = g.mean(0)
        push = np.array([c[0] * 0.9, max(c[1] - 2.0, 0) * 0.5, c[2] * 0.5])
        setv(o, lambda cc, R=R, t=t, push=push: g2b(b2g(cc) @ R.T + t + push))
    setup((L_ * 1.1, -L_ * 1.7, L_ * 1.0), (0, 0, fs[1] * 0.4))
    shot(f"{outdir}/{mid}-seg-exploded.png")
    setup((-L_ * 1.2, L_ * 1.6, L_ * 0.9), (0, 0, fs[1] * 0.4))
    shot(f"{outdir}/{mid}-seg-exploded-back.png")
print("RENDERED2", mid)
