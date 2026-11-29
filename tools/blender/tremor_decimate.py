"""Decimate the web GLB of Tremor per group (the frame budget: a machine is about 40k triangles with its code parts).

nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python tools/blender/tremor_decimate.py -- <in.glb> <out.glb> [group=tris ...]

Groups not named keep their mesh. Collapse decimation with the glTF vertices kept split (UV seams and hard normals
stay intact: they are open borders the collapse does not cross). Same export options as tremor_web_glb.py, so the
asset contract (one mesh per group, root-space geometry, identity nodes, one material, JPEG atlas) is unchanged.
"""
import bpy, sys, os, time

argv = sys.argv[sys.argv.index("--") + 1:]
GLB_IN, OUT = argv[0], argv[1]
DEFAULT = {"head": 4000, "shinL": 3500, "shinR": 3500, "trackL": 2200, "trackR": 2200, "footL": 1900,
           "footR": 1600, "thighR": 2700, "thighL": 2200, "guardL": 2000, "guardR": 1900}
target = dict(DEFAULT)
for a in argv[2:]:
    k, v = a.split("="); target[k] = int(v)
T0 = time.time()
def log(*a): print("[dec %5.1fs]" % (time.time() - T0), *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB_IN)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
total0 = total1 = 0
for o in meshes:
    me = o.data
    me.calc_loop_triangles()
    n0 = len(me.loop_triangles)
    total0 += n0
    want = target.get(o.name)
    if want and want < n0:
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.use_collapse_triangulate = True
        mod.ratio = want / n0
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    me = o.data
    me.calc_loop_triangles()
    n1 = len(me.loop_triangles)
    total1 += n1
    log("%-9s %5d -> %5d" % (o.name, n0, n1))
log("total", total0, "->", total1)

bpy.ops.object.select_all(action="SELECT")
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
want = dict(filepath=OUT, export_format="GLB", use_selection=True, export_apply=False,
            export_yup=True, export_texcoords=True, export_normals=True, export_tangents=False,
            export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=92,
            export_cameras=False, export_lights=False, export_animations=False, export_skins=False,
            export_morph=False, export_extras=False, export_vertex_color="NONE", export_attributes=False,
            export_keep_originals=False)
bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})
log("exported", OUT, os.path.getsize(OUT), "bytes")
