"""
Whole vehicle GLBs for the vehicle phase (ruling R4, play-round2.md).

  Blender -b --python tools/blender/whole_vehicle.py            (run from anywhere; paths are absolute below)

For each machine: the Tripo LOW-POLY model (art/concept/mythic/models/<id>/tripo/<id>_lowpoly.glb, read-only),
  - axes: Tripo models come Y-up with the nose toward glTF +Z (Blender -Y), which is already the game's machine
    forward, so no turn is applied (checked on side renders, .work/round2/models/side-*.png);
  - origin: on the ground (lowest vertex y = 0) under the centre of the model's XZ bounding box;
  - ONE uniform scale: the model's length matches the code-built machine's footprint length (the bounds of its
    VEHICLES piece boxes), reduced if any other axis would exceed TOL x the footprint (no squashing);
  - decimate only above MAX_TRIS (the low-poly models are ~20k, so normally none);
  - one material with the base-colour atlas only, resized to TEX px (normal / roughness maps dropped: the game's
    cel ModelMaterial reads only the base colour); optional per-machine TINT pulls the grey armour toward the
    machine's paint (Phoenix: gold; the atlas is mostly dark grey with thin gold stripes);
  - GLB to game/public/assets/play/<id>-whole.glb, and whole_vehicle.json beside it in tools/blender/.
"""
import bpy, json, math, os
import numpy as np

ROOT = "/Users/homehub/Documents/Games/Unreal01/snap-titans"
SRC = f"{ROOT}/art/concept/mythic/models"
OUT = f"{ROOT}/game/public/assets/play"
REPORT = f"{ROOT}/game/tools/blender/whole_vehicle.json"
TEX = 1024
MAX_TRIS = 60000
TOL = 1.6  # no axis may exceed the code-built footprint by more than this factor
TOL_BY = {"aspidochelone": 1.25}  # the Aspidochelone is chunky: 1.6 made it crowd its neighbours and the chase camera

# code-built footprint per machine (bounds of the VEHICLES piece boxes, src/sandbox/measure.ts bounds(placeForm())),
# [x width, y height, z length] in metres; the game places the model at the footprint's XZ centre.
FOOT = {
    "kitsune": (5.204, 6.292, 7.478),
    "behemoth": (10.0, 5.6, 11.016),
    "ladon": (3.5, 7.244, 11.998),
    "phoenix": (14.0, 3.7, 13.0),
    "aspidochelone": (7.747, 8.3, 18.0),
}
# (rgb 0..1 paint, strength 0..1): grey texels are recoloured toward the paint keeping their brightness
TINT = {
    "phoenix": ((0.86, 0.66, 0.20), 0.80),
    "kitsune": ((0.24, 0.42, 0.85), 0.35),
}


def tint_image(img, paint, k):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    rgb = px[:, :3]
    mx = rgb.max(axis=1); mn = rgb.min(axis=1)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    p = np.array(paint, dtype=np.float32)
    plum = float(p @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))
    # colourise: keep the texel's brightness, take the paint's hue; lift dark armour a little so the paint reads
    col = p[None, :] * (np.clip(0.30 + lum * 1.1, 0, 1) / plum)[:, None]
    wgt = (k * np.clip(1.0 - sat / 0.35, 0, 1))[:, None]  # leave already-coloured texels (stripes, glass) alone
    rgb[:] = np.clip(rgb * (1 - wgt) + col * wgt, 0, 1)
    img.pixels.foreach_set(px.ravel())


def run(mid):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{SRC}/{mid}/tripo/{mid}_lowpoly.glb")
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    # bake parent transforms into the mesh, drop empties
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    me = o.data
    n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    lo, hi = co.min(axis=0), co.max(axis=0)
    # Blender frame: x = width, -y = forward (glTF +Z), z = up
    mw_, ml_, mh_ = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
    fw, fh, fl = FOOT[mid]
    s = fl / ml_
    tol = TOL_BY.get(mid, TOL)
    s = min(s, tol * fw / mw_, tol * fh / mh_)
    cx, cy = (hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2
    co[:, 0] = (co[:, 0] - cx) * s
    co[:, 1] = (co[:, 1] - cy) * s
    co[:, 2] = (co[:, 2] - lo[2]) * s
    me.vertices.foreach_set("co", co.ravel()); me.update()
    me.calc_loop_triangles(); tris = len(me.loop_triangles)
    if tris > MAX_TRIS:
        d = o.modifiers.new("dec", "DECIMATE"); d.ratio = MAX_TRIS / tris
        bpy.ops.object.modifier_apply(modifier="dec")
        me.calc_loop_triangles(); tris = len(me.loop_triangles)
    # material: base colour only, resized
    src_mat = me.materials[0]
    base = None
    for nd in src_mat.node_tree.nodes:
        if nd.type == "BSDF_PRINCIPLED":
            lk = nd.inputs["Base Color"].links
            if lk: base = lk[0].from_node.image
    img = base.copy(); img.name = f"{mid}_whole_basecolor"
    img.scale(TEX, TEX)
    if mid in TINT: tint_image(img, *TINT[mid])
    img.file_format = "JPEG"
    mat = bpy.data.materials.new(f"{mid}_whole")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = img
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    me.materials.clear(); me.materials.append(mat)
    o.name = f"{mid}_whole"; me.name = f"{mid}_whole"
    path = f"{OUT}/{mid}-whole.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=88, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    size = [round(float(mw_ * s), 3), round(float(mh_ * s), 3), round(float(ml_ * s), 3)]
    return {
        "file": f"{mid}-whole.glb", "scale": round(float(s), 4), "size_m": size,
        "footprint_m": [fw, fh, fl], "ratio_to_footprint": [round(size[i] / [fw, fh, fl][i], 2) for i in range(3)],
        "tris": tris, "texture_px": TEX, "tint": TINT.get(mid), "bytes": os.path.getsize(path),
    }


rep = {}
for mid in ["kitsune", "behemoth", "ladon", "phoenix", "aspidochelone"]:
    rep[mid] = run(mid)
    print("WHOLE", mid, json.dumps(rep[mid]))
rep["total"] = {"tris": sum(r["tris"] for r in rep.values()), "bytes": sum(r["bytes"] for r in rep.values())}
with open(REPORT, "w") as f: json.dump(rep, f, indent=1)
print("WHOLE total", rep["total"])
