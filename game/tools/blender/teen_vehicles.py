"""
TEEN vehicle models (round 3): one Tripo model per machine -> game/public/assets/play/teen/<id>-vehicle.glb

  nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender -b --python game/tools/blender/teen_vehicles.py -- <id> [probe]

Source (read-only): art/concept/exo/<id>/vehicle/tripo/<id>_vehicle_full_meshopt.glb, one welded textured mesh of
~4.8 M triangles (EXT_meshopt_compression, base colour + ORM + normal maps). Blender cannot read meshopt, so
teen_vehicle_prep.mjs (node + the game's meshoptimizer) decodes it and pre-simplifies to PREP_TRIS triangles with the
Tripo UVs kept (geometric error ~2e-4 of the model size, i.e. ~2 mm on a 10 m truck): .work/round3/vehicles/prep/.

Per model (same approach as chimera_model.py):
  - frame: the game's machine convention (whole.ts / whole_vehicle.py): glTF +Z forward, +Y up, +X = the machine's
    LEFT, metres, origin on the ground (lowest vertex y = 0) under the centre of the XZ bounding box. Tripo gives these
    models lying along glTF X; YAW turns the nose onto +Z (checked on the probe renders, .work/round3/vehicles/probe-*).
  - scale: one uniform scale so the length matches the military whole vehicle's length (whole_vehicle.json size_m z),
    capped so the width stays within WIDTH_CAP x the military width (the slot's footprint).
  - decimate (collapse) to TRIS on a merged copy (the prep mesh is split at UV seams; merged first so no cracks).
  - one fresh UV atlas (smart project), base colour baked from the Tripo texture on the pre-simplified mesh (Cycles EMIT,
    selected to active, two reaches); texels both reaches miss and the gutters between islands are filled from the
    nearest baked texel (dilation, no black seams). 2048 px JPEG; roughness / metalness constants per model.
  - SPLIT (Phoenix): the main rotor and tail rotor are cut out of the welded mesh by region into their own meshes,
    origin at the spin axis (see SPLIT below).
  - report <id>-vehicle.json beside the GLB; review sheet .work/round3/vehicles/<id>-sheet.png rendered from the
    EXPORTED GLB (source picture + full-detail reference + front-left / side / rear / top of the game file).
"""
import bpy, bmesh, json, math, os, subprocess, sys
import numpy as np
from mathutils import Vector

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
WORK = f"{ROOT}/.work/round3/vehicles"
OUTDIR = f"{ROOT}/game/public/assets/play/teen"
NODE = os.path.expanduser("~/.local/node/bin/node")
PREP_TRIS = 400000
TRIS = 22000
ATLAS = 2048
WIDTH_CAP = 1.3
UV_ANGLE = 66
UV_MARGIN = 0.001  # pack margin as a fraction of the atlas (~2 px); 'SCALED' margins wasted ~80 % of the atlas on ~4k islands
MIL = json.load(open(f"{ROOT}/game/tools/blender/whole_vehicle.json"))

# YAW (deg, about up) that brings the Tripo nose onto the game's forward (+Z glTF = Blender -Y). Tripo lies along X.
CFG = {
    "kitsune": {"yaw": -90, "rough": 0.6, "metal": 0.0},
    "behemoth": {"yaw": -90, "rough": 0.65, "metal": 0.0},
    "ladon": {"yaw": -90, "rough": 0.65, "metal": 0.0},
    "phoenix": {"yaw": -90, "rough": 0.55, "metal": 0.0},
    "aspidochelone": {"yaw": -90, "rough": 0.65, "metal": 0.0},
}


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return a[0], (a[1] if len(a) > 1 else "build")


def prep(mid):
    src = f"{ROOT}/art/concept/exo/{mid}/vehicle/tripo/{mid}_vehicle_full_meshopt.glb"
    out = f"{WORK}/prep/{mid}_400k.glb"
    if not (os.path.exists(out) and os.path.getmtime(out) > os.path.getmtime(src)):
        os.makedirs(f"{WORK}/prep", exist_ok=True)
        subprocess.run(["nice", "-n", "10", NODE, "--max-old-space-size=3000", f"{ROOT}/game/tools/blender/teen_vehicle_prep.mjs",
                        f"{ROOT}/game/node_modules/meshoptimizer", src, out, str(PREP_TRIS)], check=True)
    return out


def verts(o):
    co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def set_verts(o, co):
    o.data.vertices.foreach_set("co", co.ravel()); o.data.update()


def tri_count(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def activate(o, others=()):
    bpy.ops.object.select_all(action="DESELECT")
    for x in others: x.select_set(True)
    o.select_set(True); bpy.context.view_layer.objects.active = o


def import_one(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for e in [e for e in new if e.type != "MESH"]: bpy.data.objects.remove(e)
    return meshes


# ------------------------------------------------------------------ rendering (workbench, base colour texture)
def setup_render(res=(720, 540)):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_cavity = False; sh.show_shadows = False
    sh.show_specular_highlight = False
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.display_settings.display_device = "sRGB"; sc.view_settings.view_transform = "Standard"
    if not sc.world: sc.world = bpy.data.worlds.new("w")
    sh.background_type = "VIEWPORT"; sh.background_color = (0.86, 0.87, 0.89)
    sc.render.image_settings.file_format = "PNG"


def render_view(objs, direction, path, ortho=True, up=(0, 0, 1), res=(720, 540)):
    """direction: from the model towards the camera (Blender frame)."""
    setup_render(res)
    pts = np.vstack([np.hstack([verts(o), np.ones((len(o.data.vertices), 1))]) @ np.array(o.matrix_world).T for o in objs])[:, :3]
    lo, hi = pts.min(0), pts.max(0); c = (lo + hi) / 2; r = np.linalg.norm(hi - lo) / 2
    d = np.array(direction, dtype=float); d /= np.linalg.norm(d)
    cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d)
    bpy.context.scene.collection.objects.link(cam); bpy.context.scene.camera = cam
    cam_d.clip_end = 1000
    if ortho:
        cam_d.type = "ORTHO"
        # fit the projected extent
        z = -d; x = np.cross(z, up); x = x / np.linalg.norm(x) if np.linalg.norm(x) > 1e-6 else np.array([1, 0, 0]); y = np.cross(x, z)
        corners = np.array([[a, b, cc] for a in (lo[0], hi[0]) for b in (lo[1], hi[1]) for cc in (lo[2], hi[2])]) - c
        w = np.ptp(corners @ x); h = np.ptp(corners @ y)
        cam_d.ortho_scale = max(w, h * res[0] / res[1]) * 1.08
        pos = c + d * r * 3
    else:
        cam_d.lens = 70
        fov = 2 * math.atan(36 / 2 / 70)
        pos = c + d * r / math.sin(fov / 2) * 1.0
    cam.location = Vector(pos)
    if abs(d[2]) > 0.99: cam.rotation_euler = (0, 0, math.pi)  # top view: looking down, nose (-Y) at the top
    else: cam.rotation_euler = (Vector(c) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


VIEWS = {  # Blender frame after orientation: -Y forward, +X the machine's left, +Z up
    "front-left": ((0.95, -1.0, 0.42), False),
    "side": ((1, 0, 0), True),
    "rear": ((-0.35, 1, 0.25), False),
    "top": ((0, 0, 1), True),
}


def load_px(path):
    im = bpy.data.images.load(path); w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(px)
    bpy.data.images.remove(im); return px.reshape(h, w, 4)


def sheet(mid, panels, out):
    """panels: list of rows, each a list of image paths; all scaled to 720x540 cells (source picture letterboxed)."""
    W, H = 720, 540
    rows = len(panels); cols = max(len(r) for r in panels)
    S = np.ones((H * rows, W * cols, 4), dtype=np.float32)
    for ri, row in enumerate(panels):
        for ci, p in enumerate(row):
            im = bpy.data.images.load(p)
            w, h = im.size; k = min(W / w, H / h)
            im.scale(max(1, int(w * k)), max(1, int(h * k))); w2, h2 = im.size
            px = np.empty(w2 * h2 * 4, dtype=np.float32); im.pixels.foreach_get(px); px = px.reshape(h2, w2, 4)
            bpy.data.images.remove(im)
            a = px[..., 3:4]; px = px[..., :3] * a + (1 - a)  # source png has alpha: on white
            y0 = (rows - 1 - ri) * H + (H - h2) // 2; x0 = ci * W + (W - w2) // 2
            S[y0:y0 + h2, x0:x0 + w2, :3] = px
    img = bpy.data.images.new("sheet", S.shape[1], S.shape[0]); img.pixels.foreach_set(S.ravel())
    img.filepath_raw = out; img.file_format = "PNG"; img.save(); bpy.data.images.remove(img)


# ------------------------------------------------------------------ build
def orient(o, mid):
    yaw = math.radians(CFG[mid]["yaw"]); c, s = math.cos(yaw), math.sin(yaw)
    R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    v = verts(o) @ R.T
    lo, hi = v.min(0), v.max(0)
    size = hi - lo  # x width, y length, z height (Blender)
    mil = MIL[mid]["size_m"]  # [x width, y height, z length] glTF
    s = mil[2] / size[1]
    s = min(s, WIDTH_CAP * mil[0] / size[0])
    shift = np.array([-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]])
    set_verts(o, (v + shift) * s)
    return s


def probe(mid):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    o = import_one(prep(mid))[0]
    bpy.context.view_layer.objects.active = o
    s = orient(o, mid)
    v = verts(o); print("PROBE", mid, "scale", s, "lo", v.min(0), "hi", v.max(0))
    for name, (d, ortho) in VIEWS.items():
        render_view([o], d, f"{WORK}/probe-{mid}-{name}.png", ortho=ortho)
    sheet(mid, [[f"{ROOT}/art/concept/exo/{mid}/vehicle/{mid}-vehicle-src.png", f"{WORK}/probe-{mid}-front-left.png"],
                [f"{WORK}/probe-{mid}-side.png", f"{WORK}/probe-{mid}-top.png"]], f"{WORK}/probe-{mid}.png")


def set_emission_from_texture(o):
    """hi object: emission = Tripo base colour * 0.98 + 0.01 (so a baked hit is never pure black; undone after)."""
    mat = o.data.materials[0]; nt = mat.node_tree
    tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MIX"
    mix.inputs["Factor"].default_value = 0.98
    mix.inputs[6].default_value = (0.01, 0.01, 0.01, 1)  # A
    nt.links.new(tex.outputs["Color"], mix.inputs[7])     # B
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 1.0
    nt.links.new(mix.outputs[2], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])


def bake_pass(hi, lo, img, extrusion, dist):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    nt = lo.data.materials[0].node_tree
    tn = next(n for n in nt.nodes if n.type == "TEX_IMAGE"); tn.image = img
    for n in nt.nodes: n.select = False
    tn.select = True; nt.nodes.active = tn
    activate(lo, [hi])
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=extrusion, max_ray_distance=dist,
                        margin=0, use_clear=True, target="IMAGE_TEXTURES")
    px = np.empty(ATLAS * ATLAS * 4, dtype=np.float32); img.pixels.foreach_get(px)
    return px.reshape(ATLAS, ATLAS, 4)[..., :3].copy()


def fill_holes(c, m):
    """c: HxWx3 colour, m: HxW bool valid. Nearest-ish dilation (16 px), then push-pull for whatever is left."""
    c = c * m[..., None]; w = m.astype(np.float32)
    for _ in range(16):
        if w.all(): break
        cs = np.zeros_like(c); ws = np.zeros_like(w)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            cs += np.roll(np.roll(c * w[..., None], dy, 0), dx, 1); ws += np.roll(np.roll(w, dy, 0), dx, 1)
        new = (w == 0) & (ws > 0)
        c[new] = cs[new] / ws[new][:, None]; w[new] = 1
    def pp(c, w):
        h, wd = w.shape
        if h <= 1 or w.all(): return c
        c2 = (c * w[..., None]).reshape(h // 2, 2, wd // 2, 2, 3).sum((1, 3))
        w2 = w.reshape(h // 2, 2, wd // 2, 2).sum((1, 3))
        cl = c2 / np.maximum(w2, 1e-6)[..., None]
        cl = pp(cl, (w2 > 0).astype(np.float32))
        up = cl.repeat(2, 0).repeat(2, 1)
        return np.where(w[..., None] > 0, c, up)
    return pp(c, w)


def lin2srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def build(mid):
    cfg = CFG[mid]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_one(prep(mid))[0]; hi.name = "hi"
    s = orient(hi, mid)
    rep = {"id": mid, "file": f"{mid}-vehicle.glb", "units": "metres",
           "axes": "glTF: +z forward (the machine faces +z), +y up, +x = the machine's LEFT (same as <id>-whole.glb)",
           "origin": "ground (lowest vertex y = 0) under the centre of the XZ bounding box",
           "scale_from_tripo": round(float(s), 4), "yaw_deg_from_tripo": cfg["yaw"]}
    if mid in MIRROR:
        rep["mirror"] = mirror_half(hi, **MIRROR[mid])
    render_view([hi], VIEWS["front-left"][0], f"{WORK}/{mid}-ref-front-left.png", ortho=False)

    # ---- low: merged copy, decimated
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = lo.data.name = f"{mid}_vehicle"
    bpy.context.scene.collection.objects.link(lo)
    bm = bmesh.new(); bm.from_mesh(lo.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(lo.data); bm.free()
    while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
    t0 = tri_count(lo)
    activate(lo)
    d = lo.modifiers.new("dec", "DECIMATE"); d.ratio = TRIS / t0; d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
    t1 = tri_count(lo)
    if t1 > 25000:
        d = lo.modifiers.new("dec", "DECIMATE"); d.ratio = TRIS / t1; d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="dec")
    rep["prep_tris"] = t0
    lo.data.validate()
    v = verts(lo); lo_, hi_ = v.min(0), v.max(0)  # re-centre after the decimation (it moves the extremes a little)
    sh = np.array([(lo_[0] + hi_[0]) / 2, (lo_[1] + hi_[1]) / 2, lo_[2]])
    set_verts(lo, v - sh); set_verts(hi, verts(hi) - sh)  # the bake source moves with it
    # ---- UVs
    lo.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(UV_ANGLE), island_margin=UV_MARGIN, area_weight=0.0, scale_to_bounds=False)
    try: bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(rotate=True, margin=UV_MARGIN, margin_method="FRACTION")
    except Exception as e: print("pack_islands", e)
    bpy.ops.object.mode_set(mode="OBJECT")
    # ---- materials and bake
    set_emission_from_texture(hi)
    mat = bpy.data.materials.new(f"{mid}_vehicle"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = cfg["rough"]; bsdf.inputs["Metallic"].default_value = cfg["metal"]
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage")
    lo.data.materials.clear(); lo.data.materials.append(mat)
    bimg = bpy.data.images.new("bake", ATLAS, ATLAS, float_buffer=True)
    near = bake_pass(hi, lo, bimg, 0.03, 0.08)
    far = bake_pass(hi, lo, bimg, 0.15, 0.45)
    hn = near.max(-1) > 0.004; hf = far.max(-1) > 0.004
    print("COVERAGE", (hn | hf).mean())
    col = np.where(hn[..., None], near, far); ok = hn | hf
    col = (col - 0.01) / 0.98
    # island coverage (for the miss stat): the UV triangles rasterised = texels either reach could have hit
    rep["bake"] = {"method": "Cycles EMIT, selected (pre-simplified 400k Tripo mesh, original UVs + texture) to active, "
                             "reach 1: cage 0.03 m / ray 0.08 m, reach 2 where 1 missed: cage 0.15 m / ray 0.45 m; "
                             "misses and gutters filled from neighbouring texels (16 px dilation + push-pull)",
                   "texels_hit_near": int(hn.sum()), "texels_hit_far_only": int((hf & ~hn).sum()),
                   "atlas_used_frac": round(float((hn | hf).mean()), 3)}
    col = fill_holes(col.astype(np.float32), ok)
    rgba = np.ones((ATLAS, ATLAS, 4), dtype=np.float32); rgba[..., :3] = lin2srgb(col)
    aimg = bpy.data.images.new(f"{mid}_vehicle_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(rgba.ravel())
    aimg.filepath_raw = f"{WORK}/{mid}-atlas.png"; aimg.file_format = "PNG"; aimg.save()
    aimg.file_format = "JPEG"
    tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    bpy.data.images.remove(bimg)
    bpy.data.objects.remove(hi)
    # ---- normals
    lo.data.set_sharp_from_angle(angle=math.radians(40))
    # ---- spinning parts
    parts = {}
    for name, fn in SPLIT.get(mid, {}).items():
        parts[name] = fn(lo)
    v = verts(lo)
    rep["parts"] = {lo.name: {"tris": tri_count(lo), "pivot_gl": [0, 0, 0]}}
    for name, (o, piv) in parts.items():
        rep["parts"][name] = {"tris": tri_count(o), "pivot_gl": [round(float(piv[0]), 3), round(float(piv[2]), 3), round(float(-piv[1]), 3)],
                              "spin_axis_gl": SPIN_AXIS[name]}
    out = f"{OUTDIR}/{mid}-vehicle.glb"
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=86, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    rep["bytes"] = os.path.getsize(out)
    rep["material"] = {"name": mat.name, "atlas_px": ATLAS, "format": "JPEG q86", "roughness": cfg["rough"], "metalness": cfg["metal"]}
    return rep, out


def review(mid, rep, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = import_one(out)
    allv = np.vstack([np.hstack([verts(o), np.ones((len(o.data.vertices), 1))]) @ np.array(o.matrix_world).T for o in objs])[:, :3]
    lo, hi = allv.min(0), allv.max(0)
    rep["triangles"] = int(sum(tri_count(o) for o in objs))
    rep["bounds_min_gl"] = [round(float(lo[0]), 3), round(float(lo[2]), 3), round(float(-hi[1]), 3)]
    rep["bounds_max_gl"] = [round(float(hi[0]), 3), round(float(hi[2]), 3), round(float(-lo[1]), 3)]
    rep["size_m"] = [round(float(hi[0] - lo[0]), 3), round(float(hi[2] - lo[2]), 3), round(float(hi[1] - lo[1]), 3)]
    rep["forward_axis"] = "+Z"
    rep["military_whole"] = {"file": MIL[mid]["file"], "size_m": MIL[mid]["size_m"], "tris": MIL[mid]["tris"], "bytes": MIL[mid]["bytes"]}
    rep["meshes"] = [o.name for o in objs]
    for name, (dd, ortho) in VIEWS.items():
        render_view(objs, dd, f"{WORK}/{mid}-v-{name}.png", ortho=ortho)
    rows = [[f"{ROOT}/art/concept/exo/{mid}/vehicle/{mid}-vehicle-src.png", f"{WORK}/{mid}-ref-front-left.png"],
            [f"{WORK}/{mid}-v-front-left.png", f"{WORK}/{mid}-v-side.png"],
            [f"{WORK}/{mid}-v-rear.png", f"{WORK}/{mid}-v-top.png"]]
    spin = {o.name: o for o in objs if o.name in SPIN_AXIS}
    if spin:  # pivot check: the spinning parts turned about their own origin (blades must stay on the hub / in the duct)
        for o in spin.values():
            ax = SPIN_AXIS[o.name]  # glTF axis -> Blender: gl x = x, gl y = z
            o.rotation_mode = "XYZ"
            if ax == [0, 1, 0]: o.rotation_euler[2] += math.radians(40)
            else: o.rotation_euler[0] += math.radians(40)
        render_view(objs, (0, 0, 1), f"{WORK}/{mid}-v-spin-top.png", ortho=True)
        render_view(objs, (1, 0, 0), f"{WORK}/{mid}-v-spin-side.png", ortho=True)
        rows.append([f"{WORK}/{mid}-v-spin-top.png", f"{WORK}/{mid}-v-spin-side.png"])
    sheet(mid, rows, f"{WORK}/{mid}-sheet.png")
    rep["review_sheet"] = f".work/round3/vehicles/{mid}-sheet.png (row 1: source picture, full-detail reference; rows 2-3: the exported GLB)"
    with open(f"{OUTDIR}/{mid}-vehicle.json", "w") as f: json.dump(rep, f, indent=1)
    print("TEEN_VEHICLE", json.dumps(rep))


def _separate(lo, face_idx, name, pivot):
    """move the given faces of lo into a new object `name` whose origin is `pivot` (Blender frame)"""
    me = lo.data
    sel = np.zeros(len(me.polygons), dtype=bool); sel[list(face_idx)] = True
    me.polygons.foreach_set("select", sel)
    activate(lo)
    before = set(bpy.data.objects)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT"); me.polygons.foreach_set("select", sel)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.separate(type="SELECTED"); bpy.ops.object.mode_set(mode="OBJECT")
    o = [x for x in bpy.data.objects if x not in before][0]
    o.name = o.data.name = name
    set_verts(o, verts(o) - pivot); o.location = Vector(pivot.tolist())
    return o, pivot


def face_centres(o):
    c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get("center", c); return c.reshape(-1, 3)


def split_main_rotor(zc, min_span, axis_xy=None):
    """faces above the plane z = zc, connected pieces; the piece spanning > min_span m is the rotor (blades, hub and the
    top of the mast). Axis: centre of its cut ring (vertices within 0.25 m above the plane)."""
    def f(lo):
        bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table()
        up = {fa.index for fa in bm.faces if fa.calc_center_median().z > zc}
        seen, best = set(), None
        for f0 in up:
            if f0 in seen: continue
            comp, stack = [], [f0]; seen.add(f0)
            while stack:
                i = stack.pop(); comp.append(i)
                for e in bm.faces[i].edges:
                    for nb in e.link_faces:
                        if nb.index in up and nb.index not in seen: seen.add(nb.index); stack.append(nb.index)
            co = np.array([v.co[:] for i in comp for v in bm.faces[i].verts])
            span = np.ptp(co[:, :2], axis=0).max()
            if span > min_span and (best is None or len(comp) > len(best[0])): best = (comp, co)
        bm.free()
        assert best, "no rotor piece found"
        comp, co = best
        guess = co[:, :2].mean(0)  # blades roughly balance around the hub; drooping blade tips also reach the plane
        ring = co[(co[:, 2] < zc + 0.25) & (np.hypot(co[:, 0] - guess[0], co[:, 1] - guess[1]) < 0.8)]
        axis = (ring[:, :2].min(0) + ring[:, :2].max(0)) / 2
        if axis_xy is not None: axis = np.array(axis_xy)
        print("ROTOR piece lo", co.min(0), "hi", co.max(0))
        print("ROTOR guess", guess, "axis", axis, "ring", len(ring), np.ptp(ring[:, :2], axis=0))
        return _separate(lo, comp, "rotor", np.array([axis[0], axis[1], zc]))
    return f


def split_tail_rotor(y0, z0, r):
    """tail fan (spins about the machine's x axis): faces whose centre lies within r of the axis (y0, z0) on the tail"""
    def f(lo):
        c = face_centres(lo)
        sel = np.where(np.hypot(c[:, 1] - y0, c[:, 2] - z0) < r)[0]
        v = c[sel]
        piv = np.array([(v[:, 0].min() + v[:, 0].max()) / 2, (v[:, 1].min() + v[:, 1].max()) / 2, (v[:, 2].min() + v[:, 2].max()) / 2])
        return _separate(lo, sel, "tail_rotor", piv)
    return f


def mirror_half(o, keep_y_above, keep_z_above, snap=0.08):
    """Make the body symmetric: the +X half (the machine's LEFT, the side the source picture shows) replaces the -X half,
    geometry and texture (UVs copied, so both sides read the same atlas texels). Faces behind y = keep_y_above (tail boom
    end, fin, tail fan: the fin leans +X and the fan is kept as modelled) and above z = keep_z_above (mast top, rotor,
    roof spine) are left as modelled. Cut planes x = 0, y = keep_y_above, z = keep_z_above; the new half is welded on
    x = 0 and its open edges on the two other planes are snapped to the kept geometry's edges (within `snap` m)."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    for co, no in (((0, 0, 0), (1, 0, 0)), ((0, keep_y_above, 0), (0, 1, 0)), ((0, 0, keep_z_above), (0, 0, 1))):
        g = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=g, dist=1e-6, plane_co=co, plane_no=no)
    def kept(f):
        c = f.calc_center_median(); return c.y > keep_y_above or c.z > keep_z_above
    n0 = len(bm.faces)
    gone = [f for f in bm.faces if not kept(f) and f.calc_center_median().x < 0]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    src = [f for f in bm.faces if not kept(f) and f.calc_center_median().x > 0]
    dup = bmesh.ops.duplicate(bm, geom=src)
    nv = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMVert)]
    nf = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMFace)]
    for v in nv: v.co.x = -v.co.x
    bmesh.ops.reverse_faces(bm, faces=nf)
    for v in nv:
        if abs(v.co.x) < 1e-5: v.co.x = 0.0
    for v in bm.verts:
        if abs(v.co.x) < 1e-5 and not v.is_manifold: v.co.x = 0.0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # snap the new half's open edges on the y / z cut planes onto the kept geometry's open edges
    newset = set(nf)
    bnd_new, bnd_old = [], []
    for v in bm.verts:
        if not v.is_boundary or v.co.x > -1e-4: continue
        on = abs(v.co.y - keep_y_above) < 1e-4 or abs(v.co.z - keep_z_above) < 1e-4
        if not on: continue
        (bnd_new if any(f in newset for f in v.link_faces) else bnd_old).append(v)
    snapped = 0
    if bnd_new and bnd_old:
        P = np.array([v.co[:] for v in bnd_old])
        for v in bnd_new:
            d = np.linalg.norm(P - np.array(v.co[:]), axis=1); i = int(d.argmin())
            if d[i] < snap: v.co = Vector(P[i]); snapped += 1
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    open_after = sum(1 for e in bm.edges if e.is_boundary)
    bm.to_mesh(o.data); bm.free(); o.data.update()
    rep = {"plane": "x = 0 (Blender / glTF), +X half kept and mirrored", "kept_as_modelled": f"y_blender > {keep_y_above} (tail) or z > {keep_z_above} (mast top, rotor)",
           "faces_before": n0, "faces_after": len(o.data.polygons), "seam_verts_snapped": snapped,
           "seam_verts_unsnapped": len(bnd_new) - snapped, "open_edges_after": open_after}
    print("MIRROR", rep)
    return rep


# Phoenix: Tripo put the right engine pod forward (y -3.6..-2) and the left one back (y -1.6..0.8); the owner wants them
# even, matching the pictured (left) side. Body centre plane measured at x ~ -0.03 (skids +-1.9, cabin +-1.3).
MIRROR = {"phoenix": {"keep_y_above": 3.0, "keep_z_above": 4.25}}


# Phoenix: numbers in metres in the built frame (scale 13.013), read off .work/round3/vehicles/ana.py (connected pieces
# above the roof: rotor 9.7 m wide, the fin top and the roof spine stay on the body) and the side probe render.
# rotor axis: mast centre measured on the un-mirrored build (ring 0.71 x 0.77 m); the mirror leaves z > 4.25 as modelled,
# but the mirrored roof makes the ring estimate wander, so it is fixed here
SPLIT = {"phoenix": {"rotor": split_main_rotor(4.25, 6.0, axis_xy=(0.007, -1.152)), "tail_rotor": split_tail_rotor(5.0, 2.9, 0.66)}}
SPIN_AXIS = {"rotor": [0, 1, 0], "tail_rotor": [1, 0, 0]}


def main():
    mid, mode = args()
    os.makedirs(WORK, exist_ok=True)
    if mode == "probe":
        probe(mid); return
    rep, out = build(mid)
    review(mid, rep, out)


main()
