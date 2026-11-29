"""mythic_ember: the Ridgeback (Ember) Tripo model -> game/public/assets/play/ridgeback.glb (play-level1.md "Real 3D models").

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio -P tools/blender/mythic_ember.py -- \
      --model art/concept/mythic/models/ridgeback/tripo/ridgeback_lowpoly.glb \
      [--full art/concept/mythic/models/ridgeback/tripo/ridgeback_full.glb] \
      --out game/public/assets/play/ridgeback.glb --report art/concept/mythic/models/ridgeback/ember-report.json --manifest

Steps: import + join; nose to +Z (glTF; Tripo's front view; --yaw 0|90|180|270 turns it if the nose is elsewhere; auto =
the longer horizontal axis becomes the length, the head end is the end with more height); ground at y 0, centred, scaled
to 35 m long; decimate to <= 25k triangles; one Smart-UV atlas, base colour baked (Cycles EMIT) from --full or the model's
own Tripo textures into one 2048 JPEG; emissive: texels whose baked colour is molten orange (hue 10-45 deg, high value
and saturation) go to a second 2048 emissive JPEG when they cover 0.2-15 % of the used atlas, else no emissive.
"""
import bpy, bmesh, json, sys, os, math, time, argparse, colorsys
import numpy as np
from mathutils import Matrix, Vector

T0 = time.time()


def log(*a):
    print('[mythic_ember %5.1fs]' % (time.time() - T0), *a, flush=True)


argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--model', required=True)
ap.add_argument('--full', default='')
ap.add_argument('--out', required=True)
ap.add_argument('--report', required=True)
ap.add_argument('--work', default='')
ap.add_argument('--yaw', default='auto')
ap.add_argument('--length', type=float, default=35.0)
ap.add_argument('--max-tris', type=int, default=25000)
ap.add_argument('--atlas', type=int, default=2048)
ap.add_argument('--manifest', action='store_true')
A = ap.parse_args(argv)
WORK = A.work or os.path.dirname(os.path.abspath(A.report))
os.makedirs(WORK, exist_ok=True)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def import_join(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.data = o.data.copy() if o.data.users > 1 else o.data
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def verts(ob):
    a = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


body = import_join(A.model, 'body')
log('model', tris(body), 'tris')
V = verts(body)
# Blender: Z up, glTF +Z (forward) = Blender -Y
if A.yaw == 'auto':
    ext = V.max(0) - V.min(0)
    yaw = 0 if ext[1] >= ext[0] else 90
    Rz = Matrix.Rotation(math.radians(yaw), 3, 'Z')
    P = V @ np.array(Rz).T
    # head end: the end (along -Y forward / +Y back) whose last 20 % has more height
    y0, y1 = P[:, 1].min(), P[:, 1].max()
    L = y1 - y0
    front = P[P[:, 1] < y0 + 0.2 * L][:, 2].max()
    back = P[P[:, 1] > y1 - 0.2 * L][:, 2].max()
    if back > front:
        yaw += 180
    yaw_note = 'auto: long axis to Z, taller end as the head (front %.3f vs back %.3f)' % (front, back)
else:
    yaw = float(A.yaw)
    yaw_note = 'given'
Rz = Matrix.Rotation(math.radians(yaw), 4, 'Z')
P = V @ np.array(Rz.to_3x3()).T
mn, mx = P.min(0), P.max(0)
s = A.length / (mx[1] - mn[1])
M = Matrix.Diagonal((s, s, s, 1)) @ Matrix.Translation(-Vector(((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]))) @ Rz
body.data.transform(M)
size = (mx - mn) * s
log('yaw %d (%s), scale %.4f -> W %.2f L %.2f H %.2f m' % (yaw, yaw_note, s, *size))

if A.full:
    src = import_join(A.full, 'src')
    src.data.transform(M)
    src_kind = 'full-detail model'
else:
    src = body.copy()
    src.data = body.data.copy()
    bpy.context.scene.collection.objects.link(src)
    src_kind = "model's own Tripo textures"
for mat in src.data.materials:
    if not mat or not mat.node_tree:
        continue
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not bsdf or not out:
        continue
    em = nt.nodes.new('ShaderNodeEmission')
    bc = bsdf.inputs['Base Color']
    if bc.links:
        nt.links.new(bc.links[0].from_socket, em.inputs['Color'])
    else:
        em.inputs['Color'].default_value = bc.default_value
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])

pre = tris(body)
for _ in range(4):
    n = tris(body)
    if n <= A.max_tris:
        break
    md = body.modifiers.new('dec', 'DECIMATE')
    md.ratio = A.max_tris * 0.97 / n
    md.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier='dec')
log('decimate', pre, '->', tris(body))

body.data.materials.clear()
mat = bpy.data.materials.new('ridgeback_atlas')
nt = mat.node_tree if mat.node_tree else None
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Roughness'].default_value = 0.8
img = bpy.data.images.new('ridgeback_atlas', A.atlas, A.atlas, alpha=False)
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
nt.nodes.active = tex
body.data.materials.append(mat)
uv = body.data.uv_layers.new(name='atlas')
body.data.uv_layers.active = uv
uv.active_render = True
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
for u in [u for u in body.data.uv_layers if u.name != 'atlas']:
    body.data.uv_layers.remove(u)

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 1
reach = 0.006 * A.length
src.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=reach, max_ray_distance=reach * 4, margin=6)
log('baked base colour from', src_kind)
bpy.data.objects.remove(src, do_unlink=True)

px = np.array(img.pixels[:]).reshape(A.atlas, A.atlas, 4)
rgb = px[..., :3]
used = rgb.max(2) > 0
# molten orange (linear values from the bake -> approximate sRGB for the hue test)
srgb = np.clip(rgb, 0, 1) ** (1 / 2.2)
r, g, b = srgb[..., 0], srgb[..., 1], srgb[..., 2]
mxc, mnc = srgb.max(2), srgb.min(2)
sat = np.where(mxc > 0, (mxc - mnc) / np.maximum(mxc, 1e-6), 0)
hue = np.zeros_like(r)
m = (mxc == r) & (mxc > mnc)
hue[m] = (60 * ((g[m] - b[m]) / (mxc[m] - mnc[m]))) % 360
glow = used & m & (hue >= 10) & (hue <= 45) & (mxc > 0.75) & (sat > 0.55)
glow_frac = float(glow.sum() / max(1, used.sum()))
atlas_path = os.path.join(WORK, 'ridgeback_atlas.jpg')
sc.render.image_settings.file_format = 'JPEG'
sc.render.image_settings.quality = 90
img.save_render(atlas_path, scene=sc)
img.filepath = atlas_path
img.source = 'FILE'
img.reload()
emis_path = None
if 0.002 <= glow_frac <= 0.15:
    e = np.zeros_like(px)
    e[..., 3] = 1
    e[glow, :3] = rgb[glow]
    eimg = bpy.data.images.new('ridgeback_emissive', A.atlas, A.atlas, alpha=False)
    eimg.pixels[:] = e.ravel()
    emis_path = os.path.join(WORK, 'ridgeback_emissive.jpg')
    eimg.save_render(emis_path, scene=sc)
    eimg.filepath = emis_path
    eimg.source = 'FILE'
    eimg.reload()
    et = nt.nodes.new('ShaderNodeTexImage')
    et.image = eimg
    nt.links.new(et.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
log('glow texels %.2f %% of the used atlas -> emissive %s' % (100 * glow_frac, 'yes' if emis_path else 'none'))

bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath(A.out), export_format='GLB', use_selection=True, export_yup=True,
                          export_image_format='JPEG', export_jpeg_quality=90, export_materials='EXPORT', export_animations=False)
V2 = verts(body)
rep = dict(model=os.path.abspath(A.model), full=os.path.abspath(A.full) if A.full else None, colour_source=src_kind,
           out=os.path.abspath(A.out), yaw_deg=yaw, yaw_note=yaw_note, scale=s,
           size_m=dict(width=float(size[0]), length=float(size[1]), height=float(size[2])),
           bounds_gltf=dict(min=[float(V2[:, 0].min()), float(V2[:, 2].min()), float(-V2[:, 1].max())],
                            max=[float(V2[:, 0].max()), float(V2[:, 2].max()), float(-V2[:, 1].min())]),
           tris_before=pre, tris=tris(body), atlas=atlas_path, emissive=emis_path, glow_frac=round(glow_frac, 4),
           seconds=round(time.time() - T0, 1))
json.dump(rep, open(A.report, 'w'), indent=1)
log('exported', A.out, os.path.getsize(A.out) // 1024, 'KB', rep['tris'], 'tris')
if A.manifest:
    mpath = os.path.join(os.path.dirname(os.path.abspath(A.out)), 'manifest.json')
    try:
        man = json.load(open(mpath))
    except Exception:
        man = {}
    man.setdefault('ember', {})['ridgeback'] = {'file': os.path.basename(A.out)}
    json.dump(man, open(mpath, 'w'), indent=2)
    log('manifest entry ember.ridgeback ->', mpath)
