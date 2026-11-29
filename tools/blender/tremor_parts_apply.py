"""Apply a part -> rig-group mapping to the segmented Tremor GLB, split cut parts, render group-colour check views.

nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python tools/blender/tremor_parts_apply.py -- <mapping.json> <out_dir> [model.glb]

mapping.json: {"assignments":[{"part","group","disputed"?,"alt"?}], "cuts":[{"part","axis","pos","below_group","above_group"}]}
All numbers written use glTF axes: gltf (x, y, z) = blender (X, Z, -Y). Parts are looked up by name (tripo_part_N),
nothing depends on the part count, so the same script runs on the low-poly model.
Outputs in <out_dir>: front/back/left/right/top/bottom/threeq_front_left/threeq_rear_right/exploded_threeq .png,
legend.json (group -> hex), groups.json ({"groups": {...}, "meta": {...}}).
"""
import bpy, bmesh, sys, os, json, time
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
MAPPING, OUT = argv[0], argv[1]
GLB = argv[2] if len(argv) > 2 else "/Users/mr.soofian/Documents/Games/Unreal01/snap-titans/art/models/tremor/tripo/segmented/tremor_segmented.glb"
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
def log(*a): print("[apply %6.1fs]" % (time.time() - T0), *a, flush=True)

PALETTE = {  # L = light shade, R = dark shade of one hue
    "head": "#E6194B", "horn": "#FFFFB0",
    "guardL": "#7FB8FF", "guardR": "#1450B8",
    "thighL": "#8FE36A", "thighR": "#1F7A2A",
    "flapL": "#FFB3D1", "flapR": "#C2185B",
    "stackL": "#6FF0F0", "stackR": "#0C8590",
    "shinL": "#C3A2F5", "shinR": "#5B2AA0",
    "trackL": "#F7E55A", "trackR": "#9C8500",
    "footL": "#FFB347", "footR": "#C25A00",
    "ramL": "#C8F54A", "ramR": "#6B8A00",
    "pelvis": "#8B5A2B",
    "chassisL": "#A9B7C9", "chassisR": "#3E4A5A",
    "unknown": "#FFFFFF",
}
DISPUTED = "#FF00FF"
def hex2rgba(h):
    def l(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (l(r), l(g), l(b), 1.0)

def b2g(v): return (float(v[0]), float(v[2]), float(-v[1]))
def g2b(v): return Vector((v[0], -v[2], v[1]))
def base(g): return g[:-1] if g and g[-1] in "LR" and g[:-1] else g
def side(g): return g[-1] if g and g[-1] in "LR" and len(g) > 1 else ""

mp = json.load(open(MAPPING))
assign = {a["part"]: a for a in mp["assignments"]}
cuts = mp.get("cuts", [])

# ---------------- import and bake ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
bpy.context.view_layer.update()
meshes = [o for o in sc.objects if o.type == "MESH"]
for o in meshes:
    mw = o.matrix_world.copy()
    o.parent = None
    o.data.transform(mw)
    o.matrix_world = Matrix.Identity(4)
for o in list(sc.objects):
    if o.type != "MESH": bpy.data.objects.remove(o)
def part_name(o): return o.name.split(".")[0] if o.name.startswith("tripo_part_") else o.name
objs = {}          # part name -> list of (obj, group)
for o in meshes:
    pn = part_name(o); o.name = pn
    a = assign.get(pn)
    objs[pn] = [(o, a["group"] if a else "unknown")]
log("imported", len(meshes), "parts; unassigned:", [p for p in objs if p not in assign])

# ---------------- cuts ----------------
def bisect_piece(o, axis, pos):
    """Return (lo_obj or None, hi_obj or None) split by the plane axis=pos (glTF axes), lo = smaller coordinate."""
    ax = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis]
    co = g2b([pos * c for c in ax]); no = g2b(ax)
    res = []
    for clear_inner in (False, True):   # lo piece: drop the positive side (outer); hi piece: drop the negative side (inner)
        me = o.data.copy()
        bm = bmesh.new(); bm.from_mesh(me)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-6,
                               clear_inner=clear_inner, clear_outer=not clear_inner)
        bm.to_mesh(me); bm.free()
        res.append(me)
    outp = []
    for me, tag in zip(res, ("lo", "hi")):
        if len(me.polygons) == 0:
            bpy.data.meshes.remove(me); outp.append(None); continue
        no_ = bpy.data.objects.new("%s__%s" % (o.name, tag), me)
        for m in o.data.materials: me.materials.append(m)
        sc.collection.objects.link(no_)
        outp.append(no_)
    return outp

cut_log = []
cut_done = set()
for c in cuts:
    pn = c["part"]
    if pn not in objs:
        cut_log.append({"part": pn, "error": "part not in model"}); log("CUT SKIPPED, part missing", pn); continue
    newlist = []
    for (o, prev) in objs[pn]:
        lo, hi = bisect_piece(o, c["axis"], c["pos"])
        same_base = base(c["below_group"]) == base(c["above_group"])
        def resolve(g):
            if pn not in cut_done: return g      # first cut on this part: take the cut's group as given
            if same_base: return base(prev) + side(g)
            return base(g) + side(prev) if side(prev) and side(g) else g
        for tag, piece, g in (("lo", lo, c["below_group"]), ("hi", hi, c["above_group"])):
            if piece is not None: newlist.append((piece, resolve(g)))
        bpy.data.objects.remove(o)
    objs[pn] = newlist; cut_done.add(pn)
    cut_log.append({"part": pn, "axis": c["axis"], "pos": c["pos"], "pieces": [(o.name, g) for o, g in newlist]})
    log("cut", pn, c["axis"], c["pos"], "->", [(o.name, g) for o, g in newlist])
# names: pieces made from a cut get final names with their group
all_objs = []   # (obj, group, disputed, part)
for pn, lst in objs.items():
    a = assign.get(pn, {})
    for o, g in lst:
        o["rig_group"] = g
        o["part"] = pn
        dis = bool(a.get("disputed"))
        o["disputed"] = dis
        if dis: o["alt_group"] = a.get("alt", "")
        all_objs.append((o, g, dis, pn))
log("objects after cuts:", len(all_objs))

# ---------------- stats (glTF axes) ----------------
def obj_stats(o):
    me = o.data
    me.calc_loop_triangles()
    nT = len(me.loop_triangles)
    nv = len(me.vertices)
    co = np.empty(nv * 3, np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    co = co + np.array(o.location)
    g = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
    tv = np.empty(nT * 3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3)
    p0, p1, p2 = g[tv[:, 0]], g[tv[:, 1]], g[tv[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1)
    cen = ((p0 + p1 + p2) / 3 * area[:, None]).sum(0) / max(float(area.sum()), 1e-12)
    return dict(tris=nT, min=g.min(0), max=g.max(0), cen=cen, area=float(area.sum()), g=g)

def r4(a): return [round(float(x), 4) for x in a]
stats = {}
for o, g, dis, pn in all_objs: stats[o.name] = obj_stats(o)
allmin = np.min([s["min"] for s in stats.values()], 0); allmax = np.max([s["max"] for s in stats.values()], 0)
centre_g = (allmin + allmax) / 2
log("model bbox (gltf)", r4(allmin), r4(allmax), "tris", sum(s["tris"] for s in stats.values()))

groups = {}
for o, g, dis, pn in all_objs:
    s = stats[o.name]
    G = groups.setdefault(g, dict(objects=[], disputed_objects=[], tris=0, _min=[], _max=[], _cen=[], _area=[]))
    G["objects"].append(o.name); G["tris"] += s["tris"]
    if dis: G["disputed_objects"].append(o.name)
    G["_min"].append(s["min"]); G["_max"].append(s["max"]); G["_cen"].append(s["cen"]); G["_area"].append(s["area"])
gj = {}
for g, G in sorted(groups.items()):
    w = np.array(G["_area"]); cen = (np.array(G["_cen"]) * w[:, None]).sum(0) / max(w.sum(), 1e-12)
    gj[g] = dict(objects=G["objects"], disputed_objects=G["disputed_objects"], tris=G["tris"],
                 bounds_min=r4(np.min(G["_min"], 0)), bounds_max=r4(np.max(G["_max"], 0)), centroid=r4(cen))
ungrouped = [o.name for o, g, d, p in all_objs if not g or g not in PALETTE]
meta = dict(model=GLB, mapping=MAPPING, object_count=len(all_objs), total_tris=sum(s["tris"] for s in stats.values()),
            model_min=r4(allmin), model_max=r4(allmax), cuts=cut_log,
            disputed_objects=[o.name for o, g, d, p in all_objs if d], objects_without_group=ungrouped,
            unassigned_parts=[p for p in objs if p not in assign],
            palette_note="disputed objects are drawn #FF00FF but stay in their proposed group in groups.json")
json.dump({"groups": gj, "meta": meta}, open(os.path.join(OUT, "groups.json"), "w"), indent=1)
legend = dict(PALETTE); legend["disputed"] = DISPUTED
json.dump(legend, open(os.path.join(OUT, "legend.json"), "w"), indent=1)

# ---------------- colours ----------------
for o, g, dis, pn in all_objs:
    o.color = hex2rgba(DISPUTED if dis else PALETTE.get(g, PALETTE["unknown"]))

# ---------------- render ----------------
W, H = 1600, 1100
sc.render.engine = "BLENDER_WORKBENCH"
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGB"
sc.render.resolution_percentage = 100
sc.display.render_aa = "8"
sc.view_settings.view_transform = "Standard"
sh = sc.display.shading
sh.light = "FLAT"; sh.color_type = "OBJECT"; sh.show_cavity = False; sh.show_object_outline = True
sh.object_outline_color = (0, 0, 0); sh.show_shadows = False; sh.show_specular_highlight = False
sh.background_type = "WORLD"
world = bpy.data.worlds.new("w"); sc.world = world; world.color = (0.16, 0.18, 0.22)
cam_d = bpy.data.cameras.new("cam"); cam_d.type = "ORTHO"; cam_d.clip_start = 0.001; cam_d.clip_end = 50
cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
sc.render.resolution_x, sc.render.resolution_y = W, H

def corners_b(lo, hi):
    return np.array([[x, -z, y] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])

def set_cam(dir_g, pts_b, margin=1.08):
    d = g2b(dir_g).normalized(); f = -d
    upref = Vector((0, 0, 1)) if abs(d.z) < 0.98 else Vector((0, -1, 0))
    right = f.cross(upref).normalized(); up = right.cross(f).normalized()
    R = pts_b @ np.array(right); U = pts_b @ np.array(up)
    mr, mu = (R.min() + R.max()) / 2, (U.min() + U.max()) / 2
    wR, hU = float(R.max() - R.min()), float(U.max() - U.min())
    span = max(wR * margin, hU * margin * W / H)
    cam.matrix_world = Matrix.Translation(right * mr + up * mu + d * 5.0) @ Matrix((right, up, -f)).transposed().to_4x4()
    cam_d.ortho_scale = span

VIEWS = [("front", (0, 0, 1)), ("back", (0, 0, -1)), ("left", (1, 0, 0)), ("right", (-1, 0, 0)),
         ("top", (0, 1, 0)), ("bottom", (0, -1, 0)),
         ("threeq_front_left", (1, 0.7, 1)), ("threeq_rear_right", (-1, 0.7, -1))]
ALL = corners_b(allmin, allmax)
for name, d in VIEWS:
    set_cam(d, ALL)
    sc.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)
    log("rendered", name)

# exploded: each group moves outward from the model centre by 30 percent of its centroid offset
pts = []
for g, G in gj.items():
    off = 0.30 * (np.array(G["centroid"]) - centre_g)
    for n in G["objects"]:
        bpy.data.objects[n].location = g2b(off)
    pts.append(corners_b(np.array(G["bounds_min"]) + off, np.array(G["bounds_max"]) + off))
set_cam((1, 0.7, 1), np.concatenate(pts))
sc.render.filepath = os.path.join(OUT, "exploded_threeq.png")
bpy.ops.render.render(write_still=True)
log("rendered exploded_threeq")
log("done")
