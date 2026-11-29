"""
CHIMERA model for the game (round 2, CHIMERA model swap).

  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/chimera_model.py      (paths are absolute below)

Source: the Tripo segmented model art/concept/mythic/models/chimera/tripo/chimera-h35-parts-meshopt.glb (read-only;
10 parts, ~4.8 M triangles, one 256-1024 px base colour texture per part, EXT_meshopt_compression + quantised).
Blender cannot read meshopt, so it is decoded first by a small node script (written to .work, needs node + the game's
node_modules/meshoptimizer) into .work/round2/chimera-model/parts.glb; reused when present.

Tripo part index -> name (checked on part-coloured renders, .work/round2/chimera-model/r0-*.png; asserted below by the
side and height of each part after alignment):
  0 body (torso + fox head)   1 crane (grab arm + hook, right front)   2 legLH (hind left)   3 legRF (front right,
  long diagonal track leg)   4 shield (hex shield, left flank)   5 fan (nine-tail rocket fan)   6 legLF (front left,
  short, under the shield)   7 rotor (hub + 3 blades)   8 rotor blade 4 (joined to rotor)   9 side wheels (joined to body)
The model has NO hind right leg: the game mirrors legLH for it (model.ts), so nothing is exported for it.

Frame: the body's long axis (PCA of its vertices, seen from above; ~13 deg off in the Tripo pose) is turned onto the
game's forward (+Z in glTF), up +Y, the beast's left +X (the rig's L side). One uniform SCALE (metres), lowest vertex on
y = 0, body centred on x = 0 and z = 0 (the rig root is the ground origin between the feet).
Each part is its own object with its ORIGIN AT ITS JOINT (glTF node translation = pivot in the beast frame):
  body (0,0,0) | legs: centre of the top of the leg (hip) | shield: top inner edge (mount) | crane: rear end (shoulder) |
  fan: centre of its base | rotor: hub (under the antenna tip, the body's highest point).
Decimated per part (TRIS), custom normals dropped, sharp edges by angle; one material: the ten base colour textures
packed into one 2048 px atlas (cells below), JPEG. Report: .work/round2/chimera-model/chimera_model.json.
"""
import bpy, bmesh, json, math, os, subprocess
import numpy as np

ROOT = "/Users/homehub/Documents/Games/Unreal01/snap-titans"
SRC = f"{ROOT}/art/concept/mythic/models/chimera/tripo/chimera-h35-parts-meshopt.glb"
WORK = f"{ROOT}/.work/round2/chimera-model"
DECODED = f"{WORK}/parts.glb"
OUT = f"{ROOT}/game/public/assets/play/chimera-model.glb"
REPORT = f"{WORK}/chimera_model.json"
NODE = os.path.expanduser("~/.local/node/bin/node")
SCALE = 27.0
ATLAS = 2048
NAMES = {0: "body", 1: "crane", 2: "legLH", 3: "legRF", 4: "shield", 5: "fan", 6: "legLF", 7: "rotor", 8: "rotor", 9: "body"}
# triangle budget per exported part (the mirrored hind leg doubles legLH on screen)
TRIS = {"body": 30000, "crane": 9000, "legLH": 7000, "legRF": 7500, "legLF": 4500, "shield": 3500, "fan": 6500, "rotor": 2500}
# atlas cells (x, y, size) in px, bottom-left origin (Blender image space), per Tripo part index
CELLS = {0: (0, 1024, 1024), 1: (1024, 1024, 1024), 2: (0, 512, 512), 3: (512, 512, 512), 4: (0, 0, 512), 5: (512, 0, 512),
         6: (1024, 512, 512), 7: (1536, 512, 512), 8: (1024, 256, 256), 9: (1280, 256, 256)}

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


def main():
    decode()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=DECODED)
    parts = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH": continue
        idx = int(o.name.rsplit("_", 1)[1])
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        parts[idx] = o
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts.values(): o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    assert sorted(parts) == list(range(10)), sorted(parts)

    # ---- frame: body long axis (top view PCA) onto forward; Tripo +x is the front, Blender export forward is -Y
    b = verts(parts[0])
    xy = b[:, :2] - b[:, :2].mean(0)
    ev, evec = np.linalg.eigh(np.cov(xy.T)); ax = evec[:, np.argmax(ev)]
    if ax[0] < 0: ax = -ax
    yaw = math.atan2(ax[1], ax[0])
    c, s = math.cos(-yaw), math.sin(-yaw)
    R1 = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])           # body axis -> +x
    R2 = np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]])            # +x -> -y (glTF +Z), +y -> +x (glTF +X, beast left)
    R = R2 @ R1
    allv = np.vstack([verts(o) for o in parts.values()]) @ R.T
    bv = verts(parts[0]) @ R.T
    shift = np.array([-(bv[:, 0].min() + bv[:, 0].max()) / 2, -(bv[:, 1].min() + bv[:, 1].max()) / 2, -allv[:, 2].min()])
    for o in parts.values(): set_verts(o, (verts(o) @ R.T + shift) * SCALE)
    del allv, bv, b

    # sanity: the sides and heights the names promise (Blender frame: +x beast left, -y forward, +z up)
    cen = {i: verts(o).mean(0) for i, o in parts.items()}
    assert cen[1][0] < 0 and cen[1][1] < 0, "crane: right front"
    assert cen[2][0] > 0 and cen[2][1] > 0, "legLH: left hind"
    assert cen[3][0] < 0, "legRF: right"
    assert cen[4][0] > 0, "shield: left"
    assert cen[5][2] > 9, "fan: high"
    assert cen[6][0] > 0 and cen[6][1] < 0, "legLF: left front"

    # ---- hub: under the antenna tip (the body's highest vertices)
    bw = verts(parts[0]); tip = bw[bw[:, 2] > bw[:, 2].max() - 0.3].mean(0)
    rv = np.vstack([verts(parts[7]), verts(parts[8])])
    near = rv[np.hypot(rv[:, 0] - tip[0], rv[:, 1] - tip[1]) < 0.8]
    hub = np.array([tip[0], tip[1], near[:, 2].mean() if len(near) else rv[:, 2].mean()])

    # ---- atlas: every part's base colour into one image, UVs moved into its cell
    atlas = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32); atlas[..., 3] = 1
    for i, o in parts.items():
        mat = o.data.materials[0]
        img = None
        for nd in mat.node_tree.nodes:
            if nd.type == "BSDF_PRINCIPLED" and nd.inputs["Base Color"].links:
                img = nd.inputs["Base Color"].links[0].from_node.image
        x0, y0, n = CELLS[i]
        im = img.copy(); im.scale(n, n)
        px = np.empty(n * n * 4, dtype=np.float32); im.pixels.foreach_get(px)
        atlas[y0:y0 + n, x0:x0 + n] = px.reshape(n, n, 4)
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, dtype=np.float32); uv.foreach_get("uv", a); a = a.reshape(-1, 2)
        a = np.clip(a, 0, 1)
        a[:, 0] = (x0 + a[:, 0] * n) / ATLAS; a[:, 1] = (y0 + a[:, 1] * n) / ATLAS
        uv.foreach_set("uv", a.ravel())
    aimg = bpy.data.images.new("chimera_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(atlas.ravel()); aimg.file_format = "JPEG"
    del atlas
    mat = bpy.data.materials.new("chimera_model"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])

    # ---- join into the named parts
    groups = {}
    for i, o in parts.items(): groups.setdefault(NAMES[i], []).append(o)
    objs = {}
    for name, os_ in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in os_: o.select_set(True)
        bpy.context.view_layer.objects.active = os_[0]
        if len(os_) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        o.name = name; o.data.name = name
        o.data.materials.clear(); o.data.materials.append(mat)
        o.data.polygons.foreach_set("material_index", np.zeros(len(o.data.polygons), dtype=np.int32))
        objs[name] = o

    # ---- decimate, clean normals
    rep = {"scale": SCALE, "yaw_deg": round(math.degrees(yaw), 2), "parts": {}}
    for name, o in objs.items():
        t0 = tri_count(o)
        if t0 > TRIS[name]:
            bpy.context.view_layer.objects.active = o
            d = o.modifiers.new("dec", "DECIMATE"); d.ratio = TRIS[name] / t0
            bpy.ops.object.modifier_apply(modifier="dec")
        if o.data.has_custom_normals:
            bpy.context.view_layer.objects.active = o
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.data.set_sharp_from_angle(angle=math.radians(35))
        rep["parts"][name] = {"src_tris": t0, "tris": tri_count(o)}

    # ---- pivots (origin at the joint)
    def piv(name):
        v = verts(objs[name]); lo, hi = v.min(0), v.max(0)
        if name == "body": return np.zeros(3)
        if name.startswith("leg"):
            top = v[v[:, 2] > hi[2] - 0.12 * (hi[2] - lo[2])]; return top.mean(0)
        if name == "shield":
            top = v[v[:, 2] > hi[2] - 0.15 * (hi[2] - lo[2])]; p = top.mean(0); p[0] = top[:, 0].min(); return p
        if name == "crane":
            back = v[v[:, 1] > hi[1] - 0.15 * (hi[1] - lo[1])]; return back.mean(0)  # rear = +y in Blender
        if name == "fan":
            base = v[v[:, 2] < lo[2] + 0.1 * (hi[2] - lo[2])]; return base.mean(0)
        if name == "rotor": return hub
    for name, o in objs.items():
        p = piv(name)
        set_verts(o, verts(o) - p); o.location = p.tolist()
        v = verts(o) + p
        rep["parts"][name].update({"pivot_gl": [round(float(p[0]), 3), round(float(p[2]), 3), round(float(-p[1]), 3)],
                                   "lo_gl": [round(float(v[:, 0].min()), 2), round(float(v[:, 2].min()), 2), round(float(-v[:, 1].max()), 2)],
                                   "hi_gl": [round(float(v[:, 0].max()), 2), round(float(v[:, 2].max()), 2), round(float(-v[:, 1].min()), 2)]})

    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=86, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    rep["tris"] = sum(p["tris"] for p in rep["parts"].values())
    rep["tris_on_screen"] = rep["tris"] + rep["parts"]["legLH"]["tris"]
    rep["bytes"] = os.path.getsize(OUT)
    with open(REPORT, "w") as f: json.dump(rep, f, indent=1)
    print("CHIMERA_MODEL", json.dumps(rep))


main()
