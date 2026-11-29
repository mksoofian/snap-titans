"""Build the web GLB of Tremor: 16 rig-group meshes (18 with the optional bellyL/R), one material, one baked-free texture atlas.

nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python tools/blender/tremor_web_glb.py -- <lowpoly.glb> <mapping.json> <out.glb> \
    [--scale S] [--zoff Z] [--atlas 2048] [--preview <dir>]

Steps: import, bake node transforms, apply the mapping cuts (same logic as tremor_parts_apply.py), drop ramL/ramR,
pack each part's base-colour image into one atlas (no baking, plain copy + UV remap), join per group, one material,
move into rig space (glTF axes, uniform scale, z offset), export GLB (JPEG atlas) and <name>.model.json.
"""
import bpy, bmesh, sys, os, json, time, math
import numpy as np
from mathutils import Vector, Matrix

# ---------------- args ----------------
argv = sys.argv[sys.argv.index("--") + 1:]
pos_args, opts = [], {}
i = 0
while i < len(argv):
    if argv[i].startswith("--"):
        opts[argv[i][2:]] = argv[i + 1]; i += 2
    else:
        pos_args.append(argv[i]); i += 1
GLB_IN, MAPPING, OUT_GLB = pos_args[:3]
SCALE = float(opts.get("scale", 16.27))
ZOFF = float(opts.get("zoff", 0.565))
ATLAS = int(opts.get("atlas", 2048))
PREVIEW = opts.get("preview")
PAD = 4
EXPECTED = ["head", "horn", "guardL", "guardR", "thighL", "thighR", "stackL", "stackR",
            "shinL", "shinR", "trackL", "trackR", "footL", "footR", "chassisL", "chassisR"]
# optional groups: kept when a mapping assigns them (bellyL/R: the front under-hull pieces, mapping_game.json)
OPTIONAL = ["bellyL", "bellyR"]
DROP = {"ramL", "ramR"}
T0 = time.time()
def log(*a): print("[web %6.1fs]" % (time.time() - T0), *a, flush=True)
def fail(msg):
    print("FAIL:", msg, flush=True); sys.exit(1)

def g2b(v): return Vector((v[0], -v[2], v[1]))
def base(g): return g[:-1] if g and g[-1] in "LR" and g[:-1] else g
def side(g): return g[-1] if g and g[-1] in "LR" and len(g) > 1 else ""

mp = json.load(open(MAPPING))
assign = {a["part"]: a["group"] for a in mp["assignments"]}
cuts = mp.get("cuts", [])

# ---------------- import and bake node transforms ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB_IN)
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

def part_name(o): return o.name.split(".")[0]
objs = {}
for o in meshes:
    pn = part_name(o); o.name = pn
    o["part"] = pn
    if pn not in assign: fail("part %s has no assignment" % pn)
    objs[pn] = [(o, assign[pn])]
log("imported", len(meshes), "parts")

# ---------------- source texture + surface area per part (before cuts) ----------------
def base_image(o):
    mats = o.data.materials
    if not mats or mats[0] is None: return None, (0.5, 0.5, 0.5)
    m = mats[0]
    col = (0.5, 0.5, 0.5)
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                bc = n.inputs["Base Color"]
                col = tuple(bc.default_value[:3])
                if bc.is_linked and bc.links[0].from_node.type == "TEX_IMAGE":
                    return bc.links[0].from_node.image, col
    return None, col

def surface_area(o):
    me = o.data
    return float(sum(p.area for p in me.polygons))

part_info = {}
for pn, lst in objs.items():
    o = lst[0][0]
    img, col = base_image(o)
    part_info[pn] = dict(img=img, col=col, area=surface_area(o))
    # uv range
    uvl = o.data.uv_layers.active
    n = len(o.data.loops)
    uv = np.empty(n * 2, np.float32); uvl.data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    part_info[pn]["uvmin"] = uv.min(0); part_info[pn]["uvmax"] = uv.max(0)
no_img = [p for p, d in part_info.items() if d["img"] is None]
log("parts without base-colour image:", no_img)

# ---------------- cuts (same logic as tremor_parts_apply.py) ----------------
def bisect_piece(o, axis, pos):
    ax = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis]
    co = g2b([pos * c for c in ax]); no = g2b(ax)
    res = []
    for clear_inner in (False, True):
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
        no_["part"] = o["part"]
        sc.collection.objects.link(no_)
        outp.append(no_)
    return outp

cut_done = set()
for c in cuts:
    pn = c["part"]
    if pn not in objs: fail("cut part %s missing" % pn)
    newlist = []
    for (o, prev) in objs[pn]:
        # optional "only": [groups] limits a later cut to the pieces that currently carry one of those groups
        if c.get("only") and prev not in c["only"]:
            newlist.append((o, prev)); continue
        lo, hi = bisect_piece(o, c["axis"], c["pos"])
        same_base = base(c["below_group"]) == base(c["above_group"])
        def resolve(g):
            if pn not in cut_done: return g
            if same_base: return base(prev) + side(g)
            return base(g) + side(prev) if side(prev) and side(g) else g
        for piece, g in ((lo, c["below_group"]), (hi, c["above_group"])):
            if piece is not None: newlist.append((piece, resolve(g)))
        bpy.data.objects.remove(o)
    objs[pn] = newlist; cut_done.add(pn)
    log("cut", pn, c["axis"], c["pos"], "->", [(o.name, g) for o, g in newlist])

pieces = []   # (obj, group, part)
for pn, lst in objs.items():
    for o, g in lst: pieces.append((o, g, pn))

# validate groups
bad = [(o.name, g) for o, g, pn in pieces if not g or (g not in EXPECTED and g not in OPTIONAL and g not in DROP)]
if bad: fail("objects with missing/unknown group: %s" % bad)
# drop rams
for o, g, pn in [p for p in pieces if p[1] in DROP]:
    log("dropping", o.name, g, len(o.data.polygons), "polys")
    bpy.data.objects.remove(o)
pieces = [p for p in pieces if p[1] not in DROP]
present = sorted(set(g for _, g, _ in pieces))
missing = [g for g in EXPECTED if g not in present]
if missing: fail("expected groups empty: %s" % missing)
GROUPS = EXPECTED + [g for g in OPTIONAL if g in present]
log("pieces kept:", len(pieces), "groups:", len(present))

# ---------------- atlas layout ----------------
used_parts = sorted(set(pn for _, _, pn in pieces), key=lambda s: int(s.split("_")[-1]))
def src_size(pn):
    im = part_info[pn]["img"]
    return max(im.size[0], im.size[1]) if im is not None else 64
def quant(x): return max(32, int(round(x / 8.0)) * 8)

def layout(k):
    tiles = {}
    for pn in used_parts:
        t = min(quant(k * math.sqrt(part_info[pn]["area"])), max(32, src_size(pn)))
        tiles[pn] = t
    order = sorted(used_parts, key=lambda p: (-tiles[p], p))
    x = y = rowh = 0
    place = {}
    for pn in order:
        c = tiles[pn] + 2 * PAD
        if x + c > ATLAS:
            x = 0; y += rowh; rowh = 0
        if y + c > ATLAS: return None
        place[pn] = (x + PAD, y + PAD, tiles[pn])
        x += c; rowh = max(rowh, c)
    return tiles, place

lo_k, hi_k = 1.0, 20000.0
best = None
for _ in range(40):
    mid = (lo_k + hi_k) / 2
    r = layout(mid)
    if r: best = r; lo_k = mid
    else: hi_k = mid
if best is None: fail("atlas too small even for the smallest tiles")
tiles, place = best
used_px = sum((tiles[p] + 2 * PAD) ** 2 for p in used_parts)
tile_px = sum(tiles[p] ** 2 for p in used_parts)
log("atlas k=%.1f tiles=%d tile pixels %.1f%% of atlas, with padding %.1f%%, tile sizes min %d max %d" % (
    lo_k, len(used_parts), 100 * tile_px / ATLAS ** 2, 100 * used_px / ATLAS ** 2,
    min(tiles.values()), max(tiles.values())))
capped = [p for p in used_parts if tiles[p] >= src_size(p)]
log("tiles at source resolution (capped):", len(capped))

# ---------------- fill atlas (Blender image pixel order: row 0 = bottom) ----------------
atlas = np.empty((ATLAS, ATLAS, 4), np.float32)
atlas[...] = (0.5, 0.5, 0.5, 1.0)
for pn in used_parts:
    px, py, t = place[pn]
    d = part_info[pn]
    if d["img"] is None:
        c = d["col"]
        # factor is linear; convert to sRGB encoded
        enc = [(12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055) for v in c]
        tile = np.empty((t, t, 4), np.float32); tile[...] = (enc[0], enc[1], enc[2], 1.0)
    else:
        src = d["img"]
        tmp = src.copy()
        tmp.scale(t, t)
        arr = np.empty(t * t * 4, np.float32); tmp.pixels.foreach_get(arr)
        tile = arr.reshape(t, t, 4).copy(); tile[..., 3] = 1.0
        bpy.data.images.remove(tmp)
    padded = np.pad(tile, ((PAD, PAD), (PAD, PAD), (0, 0)), mode="edge")
    atlas[py - PAD:py + t + PAD, px - PAD:px + t + PAD] = padded
mean_col = atlas.reshape(-1, 4).mean(0)
atlas_img = bpy.data.images.new("tremor_atlas", ATLAS, ATLAS, alpha=False)
atlas_img.colorspace_settings.name = "sRGB"
atlas_img.pixels.foreach_set(atlas.ravel())
atlas_img.update()
log("atlas image filled")

# ---------------- UV remap ----------------
oob = {}
for pn in used_parts:
    d = part_info[pn]
    if (d["uvmin"] < -1e-4).any() or (d["uvmax"] > 1 + 1e-4).any():
        oob[pn] = (d["uvmin"].tolist(), d["uvmax"].tolist())
for o, g, pn in pieces:
    px, py, t = place[pn]
    su = t / ATLAS; ou = px / ATLAS; ov = py / ATLAS
    uvl = o.data.uv_layers.active
    for other in [l for l in o.data.uv_layers if l != uvl]:
        o.data.uv_layers.remove(other)
    n = len(o.data.loops)
    uv = np.empty(n * 2, np.float32); uvl.data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    uv = np.clip(uv, 0.0, 1.0) if False else uv
    uv[:, 0] = uv[:, 0] * su + ou
    uv[:, 1] = uv[:, 1] * su + ov
    uvl.data.foreach_set("uv", uv.ravel())
    uvl.name = "UVMap"
if oob: log("WARNING parts with UVs outside 0..1:", oob)
else: log("all UVs inside 0..1")

# ---------------- one material ----------------
mat = bpy.data.materials.new("tremor")
mat.use_nodes = True
nt = mat.node_tree
for n in list(nt.nodes):
    if n.type != "OUTPUT_MATERIAL" and n.type != "BSDF_PRINCIPLED": nt.nodes.remove(n)
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Metallic"].default_value = 0.0
bsdf.inputs["Roughness"].default_value = 0.8
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = atlas_img; tex.interpolation = "Linear"
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
mat.diffuse_color = (1, 1, 1, 1)

# ---------------- transform to rig space and join per group ----------------
# glTF (x,y,z) = blender (X, Z, -Y). Wanted glTF: p' = S*p + (0,0,ZOFF)  =>  blender: S*P + (0,-ZOFF,0)
M = Matrix.Translation((0.0, -ZOFF, 0.0)) @ Matrix.Scale(SCALE, 4)
for o, g, pn in pieces:
    me = o.data
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    me.materials.clear()
    me.materials.append(mat)
    me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), np.int32))
    me.transform(M)
    me.update()

group_obj = {}
bpy.ops.object.select_all(action="DESELECT")
for g in GROUPS:
    lst = [o for o, gg, pn in pieces if gg == g]
    bpy.ops.object.select_all(action="DESELECT")
    for o in lst: o.select_set(True)
    bpy.context.view_layer.objects.active = lst[0]
    if len(lst) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = g; ob.data.name = g
    ob.matrix_world = Matrix.Identity(4)
    for k in list(ob.keys()): del ob[k]
    group_obj[g] = ob
if len([o for o in sc.objects if o.type == "MESH"]) != len(GROUPS): fail("expected %d meshes after join" % len(GROUPS))
log("joined %d groups; custom normals:" % len(GROUPS), {g: group_obj[g].data.has_custom_normals for g in GROUPS})

# ---------------- stats in rig axes ----------------
def r4(a): return [round(float(x), 4) for x in a]
gstats = {}
allmin = np.full(3, 1e9); allmax = np.full(3, -1e9); total = 0
for g in GROUPS:
    me = group_obj[g].data
    me.calc_loop_triangles()
    nT = len(me.loop_triangles)
    nv = len(me.vertices)
    co = np.empty(nv * 3, np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    gp = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
    tv = np.empty(nT * 3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3)
    p0, p1, p2 = gp[tv[:, 0]], gp[tv[:, 1]], gp[tv[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1)
    cen = ((p0 + p1 + p2) / 3 * area[:, None]).sum(0) / max(float(area.sum()), 1e-12)
    gstats[g] = {"tris": nT, "bbox_min": r4(gp.min(0)), "bbox_max": r4(gp.max(0)), "centroid": r4(cen)}
    allmin = np.minimum(allmin, gp.min(0)); allmax = np.maximum(allmax, gp.max(0)); total += nT
log("total tris", total, "bounds", r4(allmin), r4(allmax))

# ---------------- export ----------------
os.makedirs(os.path.dirname(os.path.abspath(OUT_GLB)), exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
want = dict(filepath=OUT_GLB, export_format="GLB", use_selection=True, export_apply=False,
            export_yup=True, export_texcoords=True, export_normals=True, export_tangents=False,
            export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=90,
            export_cameras=False, export_lights=False, export_animations=False, export_skins=False,
            export_morph=False, export_extras=False, export_vertex_color="NONE", export_attributes=False,
            export_keep_originals=False)
kw = {k: v for k, v in want.items() if k in props}
log("dropped unsupported export options:", [k for k in want if k not in props])
bpy.ops.export_scene.gltf(**kw)
size = os.path.getsize(OUT_GLB)
log("exported", OUT_GLB, size, "bytes")

tiles_json = {}
for pn in used_parts:
    px, py, t = place[pn]
    tiles_json[pn] = {"x": px, "y_top": ATLAS - py - t, "size": t}
model = {"scale": SCALE, "zoff": ZOFF,
         "atlas": {"size": ATLAS, "tile_count": len(used_parts), "padding": PAD,
                   "tile_pixel_fraction": round(tile_px / ATLAS ** 2, 4),
                   "with_padding_fraction": round(used_px / ATLAS ** 2, 4),
                   "tiles_note": "x,y_top,size in pixels, origin top-left of the image", "tiles": tiles_json},
         "groups": gstats, "total_tris": total, "bounds_min": r4(allmin), "bounds_max": r4(allmax),
         "uv_out_of_range_parts": sorted(oob.keys()),
         "source": os.path.abspath(GLB_IN), "mapping": os.path.abspath(MAPPING)}
mj = os.path.splitext(OUT_GLB)[0] + ".model.json"
json.dump(model, open(mj, "w"), indent=1)
log("wrote", mj)

# ---------------- preview (re-import the exported GLB) ----------------
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    atlas_img.filepath_raw = os.path.join(PREVIEW, "tremor_web_atlas.png")
    atlas_img.file_format = "PNG"
    try: atlas_img.save()
    except Exception as e: log("atlas save skipped:", e)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=OUT_GLB)
    sc = bpy.context.scene
    ms = [o for o in sc.objects if o.type == "MESH"]
    log("preview: re-imported", len(ms), "meshes")
    W, H = 1200, 900
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGB"
    sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.resolution_percentage = 100
    sc.display.render_aa = "8"
    sc.view_settings.view_transform = "Standard"
    sh = sc.display.shading
    sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_cavity = False; sh.show_object_outline = False
    sh.show_shadows = False; sh.show_specular_highlight = False; sh.background_type = "WORLD"
    world = bpy.data.worlds.new("w"); sc.world = world; world.color = (0.16, 0.18, 0.22)
    cam_d = bpy.data.cameras.new("cam"); cam_d.type = "ORTHO"; cam_d.clip_start = 0.01; cam_d.clip_end = 500
    cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
    pts = []
    for o in ms:
        for c in o.bound_box: pts.append(np.array(o.matrix_world @ Vector(c)))
    pts = np.array(pts)
    def set_cam(dir_g, margin=1.08):
        d = g2b(dir_g).normalized(); f = -d
        upref = Vector((0, 0, 1)) if abs(d.z) < 0.98 else Vector((0, -1, 0))
        right = f.cross(upref).normalized(); up = right.cross(f).normalized()
        R = pts @ np.array(right); U = pts @ np.array(up)
        mr, mu = (R.min() + R.max()) / 2, (U.min() + U.max()) / 2
        wR, hU = float(R.max() - R.min()), float(U.max() - U.min())
        cam.matrix_world = Matrix.Translation(right * mr + up * mu + d * 100.0) @ Matrix((right, up, -f)).transposed().to_4x4()
        cam_d.ortho_scale = max(wR * margin, hU * margin * W / H)
    for name, d in [("front", (0, 0, 1)), ("left", (1, 0, 0)), ("right", (-1, 0, 0)), ("threeq", (1, 0.6, 1))]:
        set_cam(d)
        sc.render.filepath = os.path.join(PREVIEW, "tremor_web_%s.png" % name)
        bpy.ops.render.render(write_still=True)
        log("rendered", name)
log("done")
