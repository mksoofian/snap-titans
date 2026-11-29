"""
parts_cut: cut a Tripo model into the game's modules BY WHOLE PARTS (not by box planes).
  Blender -b --python tools/blender/parts_cut.py -- <id> [--out <glb>] [--report <json>] [--render <dir>]

Measured first (parts_analyse.py, parts_fullcheck.py): every mythic Tripo model, low-poly and full, is ONE welded skin
(91-99.5 % of the triangles in one shell, the rest are crumbs). So loose shells cannot be grouped; the skin is cut
along its own seams instead:
  1. the low-poly model goes into the game vehicle frame at the whole-vehicle scale (whole_vehicle.json);
  2. seeds: a face whose centre lies inside a module box (main + sub boxes) gets that module; where boxes overlap the
     smaller box wins (detail parts over the hull);
  3. every other face takes the label of the seed it reaches first over the face graph, where crossing an edge costs
     its length x (1 + concave-crease penalty + colour-edge penalty): region borders settle in concave creases and
     colour boundaries (wheel arches, turret rings, panel gaps) instead of on box planes;
  4. clean-up: label islands under MIN_ISLAND faces join the neighbour they share the longest border with;
  5. each module: its faces only, holes capped with a plain dark face (UV on a dark texel added to the atlas);
  6. fit: piece frame, ONE uniform scale (only if it overflows box + 0.10 m) and the smallest shift that brings it
     inside; hinge 'mid' pieces are then split at piece z = 0 (bisect + cap) into _a (z < 0) and _b (z > 0);
  7. GLB with one node per module (key with # as _), one shared material (1024 px atlas, whole_vehicle tint).
"""
import bpy, bmesh, sys, os, json, heapq, math
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
import parts_lib as L

argv = sys.argv[sys.argv.index("--") + 1:]
mid = argv[0]
opt = {argv[i][2:]: argv[i + 1] for i in range(1, len(argv) - 1, 2) if argv[i].startswith("--")}
OUT = opt.get("out", f"{L.SCRATCH}/{mid}.glb")
REPORT = opt.get("report", f"{L.SCRATCH}/{mid}-parts.json")
RENDER = opt.get("render", f"{L.SCRATCH}/render")
TEX = 1024
PAD = 0.10
MIN_ISLAND = 120
K_CREASE = float(opt.get("crease", 12))
K_COLOUR = float(opt.get("colour", 6))
TINT = {"phoenix": ((0.86, 0.66, 0.20), 0.80), "kitsune": ((0.24, 0.42, 0.85), 0.35)}
DARK = (0.06, 0.065, 0.075)


def tint_image(img, paint, k):  # same as game/tools/blender/whole_vehicle.py
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(-1, 4)
    rgb = px[:, :3]
    mx = rgb.max(axis=1); mn = rgb.min(axis=1)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    p = np.array(paint, dtype=np.float32)
    plum = float(p @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))
    col = p[None, :] * (np.clip(0.30 + lum * 1.1, 0, 1) / plum)[:, None]
    wgt = (k * np.clip(1.0 - sat / 0.35, 0, 1))[:, None]
    rgb[:] = np.clip(rgb * (1 - wgt) + col * wgt, 0, 1)
    img.pixels.foreach_set(px.ravel())


# ---------------------------------------------------------------- load
o = L.import_model(mid, "lowpoly")
L.to_game_frame(o, mid)
me = o.data
src_mat = me.materials[0]
base = None
for nd in src_mat.node_tree.nodes:
    if nd.type == "BSDF_PRINCIPLED":
        lk = nd.inputs["Base Color"].links
        if lk: base = lk[0].from_node.image
img = base.copy(); img.name = f"{mid}_parts_basecolor"; img.scale(TEX, TEX)
if mid in TINT: tint_image(img, *TINT[mid])
# dark patch for caps: the 12x12 texel block of the atlas that the UVs use least (bottom-left search grid)
uvl = me.uv_layers.active.data
uv = np.empty(len(uvl) * 2); uvl.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
G = 64
occ = np.zeros((G, G), dtype=np.int64)
ij = np.clip((uv * G).astype(int), 0, G - 1)
np.add.at(occ, (ij[:, 1], ij[:, 0]), 1)
gy, gx = np.unravel_index(np.argmin(occ), occ.shape)
px = np.empty(TEX * TEX * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(TEX, TEX, 4)
c = TEX // G
px[gy * c:(gy + 1) * c, gx * c:(gx + 1) * c, :3] = DARK
img.pixels.foreach_set(px.ravel())
DARK_UV = ((gx + 0.5) / G, (gy + 0.5) / G)
texpx = px[:, :, :3].copy()

mat = bpy.data.materials.new(f"{mid}_parts"); mat.use_nodes = True
bsdf = mat.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = img
mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
me.materials.clear(); me.materials.append(mat)
img.file_format = "JPEG"

# ---------------------------------------------------------------- face graph
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld UV-seam splits (UVs live on loops, kept)
bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
uvlay = bm.loops.layers.uv.active
nf = len(bm.faces)
cen = np.array([f.calc_center_median()[:] for f in bm.faces])
nor = np.array([f.normal[:] for f in bm.faces])
area = np.array([f.calc_area() for f in bm.faces])
fuv = np.array([np.mean([l[uvlay].uv[:] for l in f.loops], axis=0) for f in bm.faces])
fcol = texpx[np.clip(((1 - fuv[:, 1]) * 0 + fuv[:, 1]) * TEX, 0, TEX - 1).astype(int), np.clip(fuv[:, 0] * TEX, 0, TEX - 1).astype(int)]
# image pixel rows run bottom-up in Blender, same as UV v, so row = v * TEX

boxes = L.load_boxes(mid)["modules"]
names = [b["node"] for b in boxes]
vol = np.array([b["volume"] for b in boxes])
# the model's proportions differ from the code-built footprint (whole_vehicle.json ratio_to_footprint), so faces are
# matched to boxes in NORMALISED coordinates: the model's bbox stretched per axis onto the footprint bounds
FB = L.load_boxes(mid)["bounds"]
flo, fhi = np.array(FB["min"], float), np.array(FB["max"], float)
allv = np.array([v.co[:] for v in bm.verts]); mlo, mhi = allv.min(0), allv.max(0)
def norm(p): return (p - mlo) / (mhi - mlo) * (fhi - flo) + flo
cen_n = norm(cen)
inside = np.array([L.in_box(cen_n, b) for b in boxes])  # [module, face]
bdist = np.array([L.box_distance(cen_n, b) for b in boxes])
CORE = np.array([("core" in b["piece"]) for b in boxes])
# how far (normalised metres) outside its box a module may grow: hull unlimited, parts a little
allow = np.array([1e9 if CORE[i] else float(opt.get("grow", 0.35)) * max(b["size"]) / 2 + 0.25 for i, b in enumerate(boxes)])
lab = np.full(nf, -1)
order = np.argsort(-vol)  # big first, small overwrite
for m in order:
    lab[inside[m]] = m
seeded = lab.copy()

adj = [[] for _ in range(nf)]
for e in bm.edges:
    lf = e.link_faces
    if len(lf) != 2: continue
    a, b = lf[0].index, lf[1].index
    n1, n2 = nor[a], nor[b]
    d = cen[b] - cen[a]
    ang = math.acos(max(-1.0, min(1.0, float(n1 @ n2))))
    concave = (d @ n1) > 1e-6
    cdiff = float(np.abs(fcol[a] - fcol[b]).sum())
    w = e.calc_length() * (1 + (K_CREASE * ang / math.pi * 2 if concave else 0.0) + K_COLOUR * cdiff)
    adj[a].append((b, w, e.calc_length())); adj[b].append((a, w, e.calc_length()))

dist = np.full(nf, np.inf)
pq = []
for f in np.where(lab >= 0)[0]:
    dist[f] = 0.0; heapq.heappush(pq, (0.0, int(f), int(lab[f])))
while pq:
    d, f, m = heapq.heappop(pq)
    if d > dist[f]: continue
    lab[f] = m
    for g, w, _ in adj[f]:
        nd = d + w
        if bdist[m, g] > allow[m]: continue
        if nd < dist[g]:
            dist[g] = nd; heapq.heappush(pq, (nd, g, m))
un = lab < 0  # reached by no module within its reach: nearest box (normalised)
lab[un] = np.argmin(np.where(np.isfinite(bdist[:, un]), bdist[:, un], 1e9), axis=0)


# clean-up: small label islands merge into their longest-border neighbour
def islands():
    seen = np.zeros(nf, dtype=bool); out = []
    for s in range(nf):
        if seen[s]: continue
        st = [s]; seen[s] = True; comp = []
        while st:
            f = st.pop(); comp.append(f)
            for g, _, _ in adj[f]:
                if not seen[g] and lab[g] == lab[s]: seen[g] = True; st.append(g)
        out.append(comp)
    return out


# border smoothing: a face whose neighbours mostly carry another label (2 of 3) takes it (ragged saw-tooth borders)
for it in range(int(opt.get("smooth", 6))):
    nl = lab.copy()
    for f in range(nf):
        ls = [lab[g] for g, _, _ in adj[f]]
        if len(ls) >= 2:
            vals, cnt = np.unique(ls, return_counts=True)
            j = np.argmax(cnt)
            if vals[j] != lab[f] and cnt[j] >= 2 and bdist[vals[j], f] <= allow[vals[j]]: nl[f] = vals[j]
    lab = nl

for it in range(4):
    changed = 0
    for comp in islands():
        if len(comp) >= MIN_ISLAND: continue
        m = lab[comp[0]]
        border = {}
        cs = set(comp)
        for f in comp:
            for g, _, ln in adj[f]:
                if g not in cs and lab[g] != m: border[lab[g]] = border.get(lab[g], 0) + ln
        if border:
            nm = max(border, key=border.get)
            for f in comp: lab[f] = nm
            changed += 1
    if not changed: break

# ---------------------------------------------------------------- modules
rep = {"id": mid, "method": "seam-cut of one welded skin: box seeds + crease/colour-weighted geodesic growth, capped",
       "source": f"art/concept/mythic/models/{mid}/tripo/{mid}_lowpoly.glb", "scale_whole": json.load(open(L.WHOLE))[mid]["scale"],
       "texture_px": TEX, "params": {"crease": K_CREASE, "colour": K_COLOUR, "min_island": MIN_ISLAND}, "modules": {}}
lab_faces = {m: np.where(lab == m)[0] for m in range(len(boxes))}
whole_tris = int(sum(len(f.verts) - 2 for f in bm.faces))


def cap(bmx):
    """close every open boundary with dark faces"""
    bnd = [e for e in bmx.edges if e.is_boundary]
    if not bnd: return 0
    # walk each boundary loop and fan it from its centre (holes_fill on ragged, non-planar loops made spikes)
    ul = bmx.loops.layers.uv.active
    left = set(bnd); n = 0
    while left:
        e0 = left.pop(); loop = [e0.verts[0], e0.verts[1]]
        while True:
            v = loop[-1]
            nxt = [e for e in v.link_edges if e in left]
            if not nxt: break
            e = nxt[0]; left.discard(e)
            w = e.other_vert(v)
            if w is loop[0]: break
            loop.append(w)
        if len(loop) < 3: continue
        c = sum((v.co for v in loop), Vector()) / len(loop)
        cv = bmx.verts.new(c)
        for i in range(len(loop)):
            try:
                f = bmx.faces.new((loop[i], loop[(i + 1) % len(loop)], cv))
            except ValueError:
                continue
            for l in f.loops: l[ul].uv = DARK_UV
            n += 1
    return n


def piece_mesh(m):
    """module m's faces as a new bmesh in the PIECE frame"""
    b = boxes[m]
    R, t = L.module_frames(b)
    keep = set(lab_faces[m].tolist())
    bmx = bm.copy()
    bmx.faces.index_update(); bmx.faces.ensure_lookup_table()
    bmesh.ops.delete(bmx, geom=[f for f in bmx.faces if f.index not in keep], context="FACES")
    for v in bmx.verts:
        p = (np.array(v.co[:]) - t) @ R
        v.co = Vector(p)
    return bmx


created = []
segs = []
for m, b in enumerate(boxes):
    name = b["node"]
    if len(lab_faces[m]) == 0:
        rep["modules"][name] = {"faces": 0, "note": "no geometry reached this module"}
        continue
    bmx = piece_mesh(m)
    ncap = cap(bmx)
    seg = bpy.data.meshes.new("seg_" + name); bmx.to_mesh(seg)
    sob = bpy.data.objects.new("seg_" + name, seg); bpy.context.scene.collection.objects.link(sob); segs.append(sob)
    co = np.array([v.co[:] for v in bmx.verts])
    h = np.array(b["size"]) / 2
    if len(b["sub"]) > 1:  # Kitsune rack: fit to the bounds of all its boxes (the loader only knows the main box)
        corners = []
        for s in b["sub"]:
            Rs = np.array(s["m"]).reshape(3, 3)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        corners.append(Rs @ (np.array(s["s"]) / 2 * [sx, sy, sz]) + s["c"])
        corners = np.array(corners); lo_b, hi_b = corners.min(0), corners.max(0)
    else:
        lo_b, hi_b = -h, h
    lo, hi = co.min(0), co.max(0)
    ext = hi - lo
    lim = (hi_b - lo_b) + 2 * PAD
    s = float(min(1.0, np.min(lim / np.maximum(ext, 1e-6))))
    c0 = (lo + hi) / 2
    e = ext * s
    R_, t_ = L.module_frames(b)
    ct = (norm((R_ @ c0 + t_)[None])[0] - t_) @ R_  # where the part's centre lands in the normalised layout
    c1 = np.clip(ct, lo_b - PAD + e / 2, hi_b + PAD - e / 2)
    co2 = (co - c0) * s + c1
    for v, p in zip(bmx.verts, co2): v.co = Vector(p)
    over_main = float(np.max(np.maximum(np.abs(co2) - h, 0).max(1)))
    halves = {"": bmx}
    if b["mid"]:
        halves = {}
        for tag, clear_outer in (("_a", True), ("_b", False)):
            bh = bmx.copy()
            bmesh.ops.bisect_plane(bh, geom=bh.verts[:] + bh.edges[:] + bh.faces[:], plane_co=(0, 0, 0), plane_no=(0, 0, 1),
                                   clear_outer=clear_outer, clear_inner=not clear_outer)
            cap(bh)
            halves[tag] = bh
    info = {"faces_cut": int(len(lab_faces[m])), "cap_tris": ncap, "fit_scale": round(s, 3),
            "shift_m": np.round(c1 - c0, 3).tolist(), "size_before_m": np.round(ext, 2).tolist(), "box_m": b["size"],
            "overflow_main_box_m": round(over_main, 3), "seeded_faces": int((seeded == m).sum()), "nodes": {}}
    for tag, bh in halves.items():
        mesh = bpy.data.meshes.new(name + tag)
        bmesh.ops.recalc_face_normals(bh, faces=bh.faces[:])
        bh.to_mesh(mesh); bh.free()
        mesh.materials.append(mat)
        ob = bpy.data.objects.new(name + tag, mesh)
        bpy.context.scene.collection.objects.link(ob)
        mesh.calc_loop_triangles()
        info["nodes"][name + tag] = len(mesh.loop_triangles)
        created.append((ob, m))
    if b["mid"]: bmx.free()
    info["tris"] = sum(info["nodes"].values())
    flags = []
    if s < 0.8: flags.append(f"shrunk x{s:.2f} to fit")
    if np.linalg.norm(c1 - c0) > 0.5: flags.append(f"moved {np.linalg.norm(c1 - c0):.2f} m to fit")
    if len(b["sub"]) > 1: flags.append("fitted to rack + rod boxes; the loader checks the main box only and will shrink it")
    info["flags"] = flags
    rep["modules"][name] = info
    print("PART", name, json.dumps(info))

# ---------------------------------------------------------------- export
bpy.data.objects.remove(o)
bpy.ops.object.select_all(action="DESELECT")
for ob, _ in created: ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=False,
                          export_image_format="JPEG", export_image_quality=88, export_animations=False,
                          export_materials="EXPORT", export_texcoords=True, export_normals=True,
                          export_tangents=False, export_attributes=False, export_extras=False)
bpy.ops.object.select_all(action="DESELECT")
for ob in segs: ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=f"{L.SCRATCH}/{mid}-seg.glb", export_format="GLB", use_selection=True, export_yup=False,
                          export_image_format="JPEG", export_materials="EXPORT", export_animations=False)
# coordinates were authored in game axes (x, y up, z forward) as Blender xyz, so export_yup=False writes them as-is
rep["tris"] = sum(i.get("tris", 0) for i in rep["modules"].values())
rep["whole_tris"] = whole_tris
rep["bytes"] = os.path.getsize(OUT)
rep["worst_overflow_m"] = max(i.get("overflow_main_box_m", 0) for k, i in rep["modules"].items() if "rack" not in " ".join(i.get("flags", [])))
json.dump(rep, open(REPORT, "w"), indent=1)
print("CUT", mid, "tris", rep["tris"], "bytes", rep["bytes"], "worst overflow", rep["worst_overflow_m"])

# ---------------------------------------------------------------- label map for renders (vehicle frame, unfitted)
np.save(f"{L.SCRATCH}/{mid}-labels.npy", lab)
