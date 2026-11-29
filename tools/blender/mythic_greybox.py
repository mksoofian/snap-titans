"""mythic_greybox: grey-box stills of each vehicle alone (side and front, orthographic) from boxes.json.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/mythic_greybox.py -- \
      art/concept/mythic/models/boxes.json art/concept/mythic/models [MACHINE ...]
Writes <out>/<id lower>/greybox-side.png (camera on the right side, nose to the right) and greybox-front.png.
"""
import bpy, json, sys, os, math
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
boxes_path, out_root = argv[0], argv[1]
only = set(argv[2:])
data = json.load(open(boxes_path))


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def mat3(m):
    return Matrix(((m[0], m[1], m[2]), (m[3], m[4], m[5]), (m[6], m[7], m[8])))


def add_box(name, centre, rot, size, color):
    # vehicle frame (Y up, +Z fwd) -> Blender (Z up): (x, y, z) -> (x, -z, y)
    C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.name = name
    M = (C @ rot @ C.inverted()).to_4x4()
    o.matrix_world = Matrix.Translation(C @ Vector(centre)) @ M @ Matrix.Diagonal((size[0], size[2], size[1], 1))
    # cube scaled in Blender axes: piece x -> bx, piece z -> -by (len), piece y -> bz
    o.color = (*color, 1)
    return o


scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.color_type = 'OBJECT'
scene.display.shading.light = 'STUDIO'
scene.display.shading.show_cavity = True
scene.display.shading.show_object_outline = True
scene.render.resolution_x, scene.render.resolution_y = 960, 540
scene.render.film_transparent = False
scene.world = scene.world or bpy.data.worlds.new('w')

for mid, mach in data['machines'].items():
    if only and mid not in only:
        continue
    clear()
    col = hex_rgb(mach['color'])
    for i, mod in enumerate(mach['modules']):
        R = mat3(mod['m'])
        shade = 0.55 + 0.45 * ((i * 37) % 10) / 10
        c = tuple(min(1, v * shade + 0.15) for v in col)
        for j, sb in enumerate(mod['sub']):
            centre = Vector(mod['pos']) + R @ Vector(sb['c'])
            add_box(f"{mod['node']}.{j}", centre, R @ mat3(sb['m']), sb['s'], c if j == 0 else (0.8, 0.8, 0.82))
    # ground slab
    b = mach['bounds']
    add_box('ground', (0, -0.05, 0), Matrix.Identity(3), (40, 0.1, 40), (0.35, 0.35, 0.33))
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam = bpy.data.objects.new('cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    h = b['max'][1]
    out_dir = os.path.join(out_root, mid.lower())
    os.makedirs(out_dir, exist_ok=True)
    for view in ('side', 'front'):
        if view == 'side':
            span = max(b['max'][2] - b['min'][2], (h + 1) * 16 / 9)
            cam.location = (-60, 0, h / 2)
            cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        else:
            span = max(b['max'][0] - b['min'][0], (h + 1) * 16 / 9)
            cam.location = (0, -60, h / 2)  # vehicle +Z = Blender -Y
            cam.rotation_euler = (math.pi / 2, 0, 0)
        cam_data.ortho_scale = span * 1.15
        scene.render.filepath = os.path.join(out_dir, f'greybox-{view}.png')
        bpy.ops.render.render(write_still=True)
        print('wrote', scene.render.filepath)
