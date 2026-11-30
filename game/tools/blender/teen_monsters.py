"""
TEEN monster models (round 7): one Tripo model per monster kind -> game/public/assets/play/teen/monster-<kind>.glb

  nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender -b --python game/tools/blender/teen_monsters.py -- <kind> [probe]
  kind: dasher | stomper | spitter | boss   (boss = King Crag; source art/concept/monsters/tripo/king-crag_full_meshopt.glb)

Same pipeline as teen_vehicles.py (whose helpers are re-implemented here, that script is left as it is):
  - prep: teen_vehicle_prep.mjs (node + the game's meshoptimizer) decodes the Tripo EXT_meshopt_compression GLB (~4.9 M
    triangles, Blender cannot read meshopt) and pre-simplifies it to PREP_TRIS with the Tripo UVs kept:
    .work/round7/monsters/prep/<src>_400k.glb
  - frame: the Ridgeback rig frame (ember/model.ts): glTF +Z forward (the head), +Y up, metres, origin on the ground
    (lowest vertex y = 0) under the centre of the XZ bounding box. Tripo lays these along glTF X; YAW turns the head onto
    +Z (checked on the probe renders .work/round7/monsters/probe-<kind>.png).
  - scale: one uniform scale so the nose-to-tail length (z extent) = the Ridgeback's 35 m x the kind's size in
    ember/kinds.ts (dasher 0.6, stomper 1.4, spitter 1.0, boss 2.0), so hit volumes and reaches in the code stay right.
  - decimate (collapse) to TRIS on a merged copy; one fresh UV atlas (smart project); base colour baked from the Tripo
    texture (Cycles EMIT, selected to active, two reaches, holes filled); 2048 px JPEG.
  - emissive: the atlas masked to its saturated bright glow texels of the kind's glow hue (as mythic_ember.py did for
    ridgeback.glb), a second 2048 JPEG on the material's emissive slot, so the game can pulse the glow.
  - analysis (glTF frame, metres): feet clusters, height / width profile along z, glow blobs: the numbers the game's
    per-kind split regions and pivots (ember/kinds.ts KIND_MODELS) are read from.
  - report monster-<kind>.json beside the GLB; review sheet .work/round7/monsters/<kind>-sheet.png rendered from the
    EXPORTED GLB (concept picture + full-detail reference, front-left / side / rear / top of the game file).
"""
import bpy, bmesh, json, math, os, subprocess, sys
import numpy as np
from mathutils import Vector

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
WORK = f"{ROOT}/.work/round7/monsters"
OUTDIR = f"{ROOT}/game/public/assets/play/teen"
NODE = os.path.expanduser("~/.local/node/bin/node")
PREP_TRIS = 400000
TRIS = 16000
ATLAS = 2048
UV_ANGLE = 66
UV_MARGIN = 0.001
RIDGEBACK_LEN = 35.0  # ridgeback.glb z extent (-17.5 .. 17.5)

# yaw (deg, about up) bringing the Tripo head onto the game's forward (+Z glTF = Blender -Y); size = kinds.ts size;
# yaw: -90 puts the Tripo head on +Z; the Dasher (+17.6) and King Crag (+8.3) were modelled turned a little, the extra
# turn lines their legs up with z (measured from the leg pieces, .work/round7/monsters/scripts/legs.mjs);
# glow = hue range (deg, sRGB HSV) of the glowing cracks / core / eyes, min saturation and value
CFG = {
    "dasher": {"src": "dasher", "yaw": -72.4, "xshift": 1.0, "size": 0.6, "glow": ((150, 185), 0.45, 0.80), "rough": 0.8},
    "stomper": {"src": "stomper", "yaw": -90, "size": 1.4, "glow": ((270, 320), 0.40, 0.62), "rough": 0.8},
    "spitter": {"src": "spitter", "yaw": -90, "size": 1.0, "glow": ((38, 66), 0.50, 0.70), "rough": 0.8},
    "boss": {"src": "king-crag", "yaw": -81.7, "size": 2.0, "glow": ((-8, 30), 0.60, 0.70), "rough": 0.8},
}


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return a[0], (a[1] if len(a) > 1 else "build")


def prep(kind):
    s = CFG[kind]["src"]
    src = f"{ROOT}/art/concept/monsters/tripo/{s}_full_meshopt.glb"
    out = f"{WORK}/prep/{s}_400k.glb"
    if not (os.path.exists(out) and os.path.getmtime(out) > os.path.getmtime(src)):
        os.makedirs(f"{WORK}/prep", exist_ok=True)
        subprocess.run(["nice", "-n", "10", NODE, "--max-old-space-size=3000", f"{ROOT}/game/tools/blender/teen_vehicle_prep.mjs",
                        f"{ROOT}/game/node_modules/meshoptimizer", src, out, str(PREP_TRIS)], check=True)
    return out


def concept(kind):
    return f"{ROOT}/art/concept/monsters/{CFG[kind]['src']}.png"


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
    cam_d.clip_end = 2000
    if ortho:
        cam_d.type = "ORTHO"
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
    if abs(d[2]) > 0.99: cam.rotation_euler = (0, 0, math.pi)  # top view: looking down, head (-Y) at the top
    else: cam.rotation_euler = (Vector(c) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


VIEWS = {  # Blender frame after orientation: -Y forward (head), +X the monster's left, +Z up
    "front-left": ((0.95, -1.0, 0.42), False),
    "side": ((1, 0, 0), True),
    "rear": ((-0.35, 1, 0.25), False),
    "top": ((0, 0, 1), True),
}


def sheet(panels, out):
    """panels: rows of image paths; each scaled into a 720x540 cell (letterboxed, alpha on white)."""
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
            a = px[..., 3:4]; px = px[..., :3] * a + (1 - a)
            y0 = (rows - 1 - ri) * H + (H - h2) // 2; x0 = ci * W + (W - w2) // 2
            S[y0:y0 + h2, x0:x0 + w2, :3] = px
    img = bpy.data.images.new("sheet", S.shape[1], S.shape[0]); img.pixels.foreach_set(S.ravel())
    img.filepath_raw = out; img.file_format = "PNG"; img.save(); bpy.data.images.remove(img)


# ------------------------------------------------------------------ build
def orient(o, kind, yaw=None):
    yaw = math.radians(CFG[kind]["yaw"] if yaw is None else yaw); c, s = math.cos(yaw), math.sin(yaw)
    R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    v = verts(o) @ R.T
    lo, hi = v.min(0), v.max(0)
    size = hi - lo  # x width, y length, z height (Blender)
    s = RIDGEBACK_LEN * CFG[kind]["size"] / size[1]
    shift = np.array([-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]])
    set_verts(o, (v + shift) * s)
    return s


def probe(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    o = import_one(prep(kind))[0]
    bpy.context.view_layer.objects.active = o
    s = orient(o, kind)
    v = verts(o); print("PROBE", kind, "scale", s, "lo", v.min(0), "hi", v.max(0))
    for name, (d, ortho) in VIEWS.items():
        render_view([o], d, f"{WORK}/probe-{kind}-{name}.png", ortho=ortho)
    sheet([[concept(kind), f"{WORK}/probe-{kind}-front-left.png"],
           [f"{WORK}/probe-{kind}-side.png", f"{WORK}/probe-{kind}-top.png"]], f"{WORK}/probe-{kind}.png")


def set_emission_from_texture(o):
    """hi object: emission = Tripo base colour * 0.98 + 0.01 (so a baked hit is never pure black; undone after)."""
    mat = o.data.materials[0]; nt = mat.node_tree
    tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MIX"
    mix.inputs["Factor"].default_value = 0.98
    mix.inputs[6].default_value = (0.01, 0.01, 0.01, 1)
    nt.links.new(tex.outputs["Color"], mix.inputs[7])
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 1.0
    nt.links.new(mix.outputs[2], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])


def bake_pass(hi, lo, img, extrusion, dist):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    nt = lo.data.materials[0].node_tree
    tn = next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.name == "bake_target"); tn.image = img
    for n in nt.nodes: n.select = False
    tn.select = True; nt.nodes.active = tn
    activate(lo, [hi])
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=extrusion, max_ray_distance=dist,
                        margin=0, use_clear=True, target="IMAGE_TEXTURES")
    px = np.empty(ATLAS * ATLAS * 4, dtype=np.float32); img.pixels.foreach_get(px)
    return px.reshape(ATLAS, ATLAS, 4)[..., :3].copy()


def fill_holes(c, m):
    """c: HxWx3 colour, m: HxW bool valid. 16 px dilation, then push-pull for whatever is left."""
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


def glow_mask(srgb, kind):
    """saturated bright texels of the kind's glow hue (sRGB HSV)"""
    (h0, h1), smin, vmin = CFG[kind]["glow"]
    r, g, b = srgb[..., 0], srgb[..., 1], srgb[..., 2]
    mx, mn = srgb.max(-1), srgb.min(-1); dl = np.maximum(mx - mn, 1e-6)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    hue = np.where(mx == r, 60 * ((g - b) / dl) % 360, np.where(mx == g, 60 * ((b - r) / dl) + 120, 60 * ((r - g) / dl) + 240))
    hue = np.where(hue > 180 + (h0 + h1) / 2, hue - 360, hue)  # so a red range like (-8, 30) works
    return (mx - mn > 0.05) & (hue >= h0) & (hue <= h1) & (sat >= smin) & (mx >= vmin)


def build(kind):
    cfg = CFG[kind]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_one(prep(kind))[0]; hi.name = "hi"
    s = orient(hi, kind)
    rep = {"kind": kind, "file": f"monster-{kind}.glb", "source": f"art/concept/monsters/tripo/{cfg['src']}_full_meshopt.glb",
           "units": "metres", "axes": "glTF: +z forward (the head), +y up, +x = the monster's LEFT (Ridgeback rig frame)",
           "origin": "ground (lowest vertex y = 0) under the centre of the XZ bounding box",
           "length_rule": f"z extent = Ridgeback {RIDGEBACK_LEN} m x kind size {cfg['size']} = {RIDGEBACK_LEN * cfg['size']} m",
           "scale_from_tripo": round(float(s), 4), "yaw_deg_from_tripo": cfg["yaw"]}
    render_view([hi], VIEWS["front-left"][0], f"{WORK}/{kind}-ref-front-left.png", ortho=False)

    # ---- low: merged copy, decimated
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = lo.data.name = f"monster_{kind}"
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
    if t1 > 18000:
        d = lo.modifiers.new("dec", "DECIMATE"); d.ratio = TRIS / t1; d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="dec")
    rep["prep_tris"] = t0
    lo.data.validate()
    v = verts(lo); lo_, hi_ = v.min(0), v.max(0)  # re-centre after the decimation
    # x: the bounding box centre, then the kind's xshift (glTF x, metres) so the legs' midline sits on x = 0 (the
    # Dasher's tail sweeps to one side and would pull the box centre off the body)
    sh = np.array([(lo_[0] + hi_[0]) / 2 - cfg.get("xshift", 0.0), (lo_[1] + hi_[1]) / 2, lo_[2]])
    set_verts(lo, v - sh); set_verts(hi, verts(hi) - sh)
    # ---- UVs
    lo.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(UV_ANGLE), island_margin=UV_MARGIN, area_weight=0.0, scale_to_bounds=False)
    try: bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(rotate=True, margin=UV_MARGIN, margin_method="FRACTION")
    except Exception as e: print("pack_islands", e)
    bpy.ops.object.mode_set(mode="OBJECT")
    # ---- materials and bake
    set_emission_from_texture(hi)
    mat = bpy.data.materials.new(f"monster_{kind}"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = cfg["rough"]; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.name = "bake_target"
    lo.data.materials.clear(); lo.data.materials.append(mat)
    bimg = bpy.data.images.new("bake", ATLAS, ATLAS, float_buffer=True)
    near = bake_pass(hi, lo, bimg, 0.03 * cfg["size"], 0.08 * cfg["size"] * 3)
    far = bake_pass(hi, lo, bimg, 0.15 * cfg["size"] * 3, 0.45 * cfg["size"] * 3)
    hn = near.max(-1) > 0.004; hf = far.max(-1) > 0.004
    print("COVERAGE", (hn | hf).mean())
    col = np.where(hn[..., None], near, far); ok = hn | hf
    col = (col - 0.01) / 0.98
    rep["bake"] = {"method": "Cycles EMIT, selected (pre-simplified 400k Tripo mesh, its UVs + texture) to active, two reaches "
                             "(scaled with the kind's size); misses and gutters filled from neighbouring texels (16 px dilation + push-pull)",
                   "texels_hit_near": int(hn.sum()), "texels_hit_far_only": int((hf & ~hn).sum()),
                   "atlas_used_frac": round(float((hn | hf).mean()), 3)}
    col = fill_holes(col.astype(np.float32), ok)
    srgb = lin2srgb(col)
    rgba = np.ones((ATLAS, ATLAS, 4), dtype=np.float32); rgba[..., :3] = srgb
    aimg = bpy.data.images.new(f"monster_{kind}_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(rgba.ravel())
    aimg.filepath_raw = f"{WORK}/{kind}-atlas.png"; aimg.file_format = "PNG"; aimg.save()
    aimg.file_format = "JPEG"
    tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    # ---- emissive: the glow texels only (1 px grown so the JPEG edge does not eat thin cracks)
    gm = glow_mask(srgb, kind) & ok
    used = float(ok.sum())
    rep["glow_frac_of_used"] = round(float(gm.sum()) / max(1.0, used), 4)
    g2 = gm.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): g2 |= np.roll(np.roll(gm, dy, 0), dx, 1)
    e = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32); e[..., 3] = 1
    e[g2, :3] = srgb[g2]
    eimg = bpy.data.images.new(f"monster_{kind}_emissive", ATLAS, ATLAS)
    eimg.pixels.foreach_set(e.ravel())
    eimg.filepath_raw = f"{WORK}/{kind}-emissive.png"; eimg.file_format = "PNG"; eimg.save()
    eimg.file_format = "JPEG"
    et = mat.node_tree.nodes.new("ShaderNodeTexImage"); et.image = eimg
    mat.node_tree.links.new(et.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    bpy.data.images.remove(bimg)
    bpy.data.objects.remove(hi)
    # ---- normals
    lo.data.set_sharp_from_angle(angle=math.radians(40))
    out = f"{OUTDIR}/monster-{kind}.glb"
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=84, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    rep["bytes"] = os.path.getsize(out)
    rep["material"] = {"name": mat.name, "atlas_px": ATLAS, "format": "JPEG q84", "emissive": "same atlas masked to the glow texels",
                       "roughness": cfg["rough"], "metalness": 0.0}
    return rep, out


# ------------------------------------------------------------------ analysis (glTF frame)
def analyse(objs, emis_px):
    """numbers for the game's split: feet, z profile, glow blobs. All glTF frame (x left, y up, z forward)."""
    o = objs[0]
    me = o.data
    me.calc_loop_triangles()
    V = verts(o); P = np.stack([V[:, 0], V[:, 2], -V[:, 1]], -1)  # Blender -> glTF
    lo, hi = P.min(0), P.max(0); H = hi[1] - lo[1]
    an = {}
    # feet: vertices in the lowest 6 % of the height, split by the sign of x and z about their own centre
    f = P[P[:, 1] < lo[1] + 0.06 * H]
    zc = (f[:, 2].min() + f[:, 2].max()) / 2
    feet = []
    for front in (1, -1):
        for left in (1, -1):
            m = (np.sign(f[:, 2] - zc) == front) & (np.sign(f[:, 0]) == left)
            if m.sum():
                q = f[m]; feet.append({"front": front > 0, "left": left > 0, "centre": [round(float(x), 2) for x in (q.min(0) + q.max(0)) / 2],
                                       "min": [round(float(x), 2) for x in q.min(0)], "max": [round(float(x), 2) for x in q.max(0)]})
    an["feet"] = feet
    # z profile: per slice, lowest and highest y, |x| max, and lowest y of the central band (|x| < 25 % width: belly)
    W = hi[0] - lo[0]
    prof = []
    n = 24
    for i in range(n):
        z0 = lo[2] + (hi[2] - lo[2]) * i / n; z1 = lo[2] + (hi[2] - lo[2]) * (i + 1) / n
        q = P[(P[:, 2] >= z0) & (P[:, 2] < z1)]
        if not len(q): continue
        c = q[np.abs(q[:, 0]) < 0.25 * W / 2 * 2]
        prof.append({"z": round(float((z0 + z1) / 2), 2), "y_min": round(float(q[:, 1].min()), 2), "y_max": round(float(q[:, 1].max()), 2),
                     "x_abs_max": round(float(np.abs(q[:, 0]).max()), 2),
                     "belly_y_min": round(float(c[:, 1].min()), 2) if len(c) else None,
                     "spine_y_max": round(float(c[:, 1].max()), 2) if len(c) else None})
    an["profile_z"] = prof
    # glow: triangles whose UV centre samples a lit emissive texel; blobs on a coarse grid (cell = 4 % of the length)
    uvl = me.uv_layers.active.data
    tris = me.loop_triangles
    cen = np.empty((len(tris), 3)); nor = np.empty((len(tris), 3)); uvc = np.empty((len(tris), 2)); area = np.empty(len(tris))
    for i, t in enumerate(tris):
        cen[i] = t.center[:]; nor[i] = t.normal[:]; area[i] = t.area
        u = sum((uvl[l].uv for l in t.loops), Vector((0, 0))) / 3; uvc[i] = (u.x, u.y)
    h, w = emis_px.shape[:2]
    px = np.clip((uvc[:, 0] * w).astype(int), 0, w - 1); py = np.clip((uvc[:, 1] * h).astype(int), 0, h - 1)
    lit = emis_px[py, px, :3].max(-1) > 0.2
    C = np.stack([cen[:, 0], cen[:, 2], -cen[:, 1]], -1); N = np.stack([nor[:, 0], nor[:, 2], -nor[:, 1]], -1)
    an["glow_tris"] = int(lit.sum())
    cell = 0.04 * (hi[2] - lo[2])
    blobs = {}
    for i in np.where(lit)[0]:
        k = tuple((C[i] // cell).astype(int))
        b = blobs.setdefault(k, [0.0, np.zeros(3), np.zeros(3)])
        b[0] += area[i]; b[1] += C[i] * area[i]; b[2] += N[i] * area[i]
    # merge neighbouring cells into blobs (flood fill on the grid)
    keys = set(blobs); out = []
    while keys:
        k0 = keys.pop(); stack = [k0]; comp = [k0]
        while stack:
            k = stack.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        nk = (k[0] + dx, k[1] + dy, k[2] + dz)
                        if nk in keys: keys.remove(nk); stack.append(nk); comp.append(nk)
        a = sum(blobs[k][0] for k in comp); c = sum(blobs[k][1] for k in comp) / max(a, 1e-9); nn = sum(blobs[k][2] for k in comp)
        nn = nn / max(np.linalg.norm(nn), 1e-9)
        out.append({"area_m2": round(float(a), 2), "centre": [round(float(x), 2) for x in c], "normal": [round(float(x), 2) for x in nn], "cells": len(comp)})
    out.sort(key=lambda b: -b["area_m2"])
    an["glow_blobs"] = out[:12]
    return an


def review(kind, rep, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = import_one(out)
    allv = np.vstack([np.hstack([verts(o), np.ones((len(o.data.vertices), 1))]) @ np.array(o.matrix_world).T for o in objs])[:, :3]
    lo, hi = allv.min(0), allv.max(0)
    rep["triangles"] = int(sum(tri_count(o) for o in objs))
    rep["bounds_min_gl"] = [round(float(lo[0]), 3), round(float(lo[2]), 3), round(float(-hi[1]), 3)]
    rep["bounds_max_gl"] = [round(float(hi[0]), 3), round(float(hi[2]), 3), round(float(-lo[1]), 3)]
    rep["size_m"] = [round(float(hi[0] - lo[0]), 3), round(float(hi[2] - lo[2]), 3), round(float(hi[1] - lo[1]), 3)]
    rep["forward_axis"] = "+Z"
    rep["meshes"] = [o.name for o in objs]
    # emissive image of the exported material (for the analysis)
    mat = objs[0].data.materials[0]
    em_img = None
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image and any(l.to_socket.name.startswith("Emission") for l in n.outputs["Color"].links):
            em_img = n.image
    if em_img is None:  # importer may route it through other nodes: take the image whose name says emissive
        em_img = next((i for i in bpy.data.images if "emissive" in i.name.lower()), None)
    if em_img is not None:
        w, h = em_img.size; px = np.empty(w * h * 4, dtype=np.float32); em_img.pixels.foreach_get(px)
        rep["analysis"] = analyse(objs, px.reshape(h, w, 4))
    # workbench shows the material's ACTIVE image node: the base colour for the views, the emissive for one extra panel
    nt = mat.node_tree
    base = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image is not em_img), None)
    if base: nt.nodes.active = base
    for name, (dd, ortho) in VIEWS.items():
        render_view(objs, dd, f"{WORK}/{kind}-v-{name}.png", ortho=ortho)
    emis_panel = f"{WORK}/{kind}-v-emissive.png"
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image is em_img: nt.nodes.active = n
    render_view(objs, VIEWS["front-left"][0], emis_panel, ortho=False)
    rows = [[concept(kind), f"{WORK}/{kind}-ref-front-left.png", emis_panel],
            [f"{WORK}/{kind}-v-front-left.png", f"{WORK}/{kind}-v-side.png"],
            [f"{WORK}/{kind}-v-rear.png", f"{WORK}/{kind}-v-top.png"]]
    sheet(rows, f"{WORK}/{kind}-sheet.png")
    rep["review_sheet"] = f".work/round7/monsters/{kind}-sheet.png (row 1: concept picture, full-detail reference; rows 2-3: the exported GLB)"
    with open(f"{OUTDIR}/monster-{kind}.json", "w") as f: json.dump(rep, f, indent=1)
    print("TEEN_MONSTER", json.dumps({k: rep[k] for k in ("kind", "triangles", "bytes", "size_m", "glow_frac_of_used")}))


def main():
    kind, mode = args()
    os.makedirs(WORK, exist_ok=True)
    kinds = list(CFG) if kind == "all" else [kind]
    for k in kinds:
        if mode == "probe":
            probe(k); continue
        if mode == "review":
            rep = json.load(open(f"{OUTDIR}/monster-{k}.json")); review(k, rep, f"{OUTDIR}/monster-{k}.glb"); continue
        rep, out = build(k)
        review(k, rep, out)


main()
