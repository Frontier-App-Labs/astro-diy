"""Export the assembled reference unit to a single glTF binary with selectable parts.

Run with Blender 5.2: blender -b --python-exit-code 1 -P models/export.py
"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'src'))
from peripheral_detail import apply_peripheral_detail
from pi_detail import enrich

description = json.loads((ROOT / 'base/assembly.json').read_text())
assert description['units'] == 'mm'
bpy.ops.wm.read_factory_settings(use_empty=True)
base_color = {
    'case': (.83, .84, .82), 'glass': (.008, .015, .024),
    'black-plastic': (.020, .022, .024), 'white-plastic': (.81, .82, .78),
    'pcb': (.016, .15, .063), 'pcb-blue': (.015, .092, .34),
    'pcb-black': (.022, .027, .031), 'metal': (.65, .68, .72),
    'brass': (.71, .47, .14), 'aluminium': (.54, .57, .61),
    'rubber': (.027, .029, .031), 'plug': (.08, .09, .09)
}
materials = {}
pieces = {}
for part in description['parts']:
    bpy.ops.wm.stl_import(filepath=str(ROOT / 'base' / part['file']))
    obj = bpy.context.object
    obj.name = part['name']
    key = part['material']
    if key not in materials:
        mat = bpy.data.materials.new(key)
        mat.diffuse_color = (*base_color[key], 1)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = mat.diffuse_color
        bsdf.inputs['Metallic'].default_value = .76 if key in {'brass','metal','aluminium'} else .03
        bsdf.inputs['Roughness'].default_value = .17 if key == 'glass' else .43
        materials[key] = mat
    obj.data.materials.append(materials[key])
    pieces[obj.name] = obj
apply_peripheral_detail(pieces)
enrich(pieces)
transform = Matrix.Scale(.001, 4) @ Matrix(description['device_to_counter'])
for name, obj in pieces.items():
    obj.matrix_world = transform
    obj.data.name = name
bpy.ops.object.select_all(action='DESELECT')
for obj in pieces.values():
    obj.select_set(True)
# Standalone downloads also carry the same rights and notices as the source checkout.
copyright_text = '\n\n'.join([
    (ROOT.parent / 'LICENSE').read_text(encoding='utf-8').strip(),
    'Raspberry Pi 5 geometry, tessellated from the manufacturer’s CAD.\n'
    + (ROOT / 'src/models/raspberry-pi/LICENSE.txt').read_text(encoding='utf-8').strip(),
    'JST B2B-XH-A connector, copyright 2019 René Pöschl (KiCad 3D library). '
    'Original geometry converted to glTF and placed in the assembly.\n'
    'https://github.com/KiCad/kicad-packages3D/blob/master/Connector_JST.3dshapes/'
    'JST_XH_B2B-XH-A_1x02_P2.50mm_Vertical.wrl\n'
    + (ROOT / 'src/vendor/kicad/LICENSE.md').read_text(encoding='utf-8').strip(),
])
bpy.ops.export_scene.gltf(export_copyright=copyright_text, filepath=str(ROOT / 'astro-assembly.glb'), export_format='GLB',
    use_selection=True, export_cameras=False, export_lights=False, export_animations=False,
    export_extras=False)
print(f'Exported {len(pieces)} named components.')
