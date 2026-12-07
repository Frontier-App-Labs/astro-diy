"""Install the vendor Raspberry Pi 5 mesh and the 52Pi Armor Lite V5 visual model.

All geometry is in Astro's device-space mm. Positive D in cooler specifications
points toward the back of the device (negative device Z). Case CAD is untouched.
Source, alignment and licensing details are in models/raspberry-pi/SOURCES.md.
"""

from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


def finish(name, color, roughness, metallic):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return mat


def fit_mesh(obj, mesh):
    old = obj.data
    obj.data = mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)


def board(objects):
    path = Path(__file__).parent / "models" / "raspberry-pi" / "pi5.npz"
    with np.load(path, allow_pickle=False) as source:
        materials = []
        for i, srgb in enumerate(source["colors"]):
            rgb = np.where(
                srgb < 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4
            )
            neutral_bright = max(srgb) - min(srgb) < 0.13 and min(srgb) > 0.43
            gold = srgb[0] > 0.72 and srgb[1] > 0.49 and srgb[2] < srgb[1] * 0.87
            metal = 0.73 if neutral_bright or gold else 0.08
            materials.append(
                finish(f"Pi 5 / {i:02}", rgb, 0.33 if metal > 0.5 else 0.42, metal)
            )
        for name in ("pi-pcb", "pi-ports", "pi-small-parts"):
            vertices, faces, slots = (
                source[name + "_" + key] for key in ("xyz", "tri", "mat")
            )
            mesh = bpy.data.meshes.new("Raspberry Pi 5 / " + name)
            mesh.vertices.add(len(vertices))
            mesh.vertices.foreach_set("co", vertices.ravel())
            mesh.loops.add(faces.size)
            mesh.loops.foreach_set("vertex_index", faces.ravel())
            mesh.polygons.add(len(faces))
            mesh.polygons.foreach_set(
                "loop_start", np.arange(0, faces.size, 3, dtype=np.int32)
            )
            for mat in materials:
                mesh.materials.append(mat)
            mesh.polygons.foreach_set("material_index", slots.astype(np.int32))
            mesh.update(calc_edges=True)
            mesh.set_sharp_from_angle(angle=pi / 6)
            fit_mesh(objects[name], mesh)


def cooler(obj):
    # Original geometry using the 52Pi drawing and the two screw locations
    # measured in Astro's case CAD. All fins sit on one machined aluminum base.
    verts, faces, slots = [], [], []
    materials = [
        finish("Armor / anodized aluminum", (0.055, 0.060, 0.065), 0.31, 0.69),
        finish("Armor / rotor polymer", (0.024, 0.026, 0.028), 0.35, 0.15),
        finish("Armor / hub", (0.037, 0.040, 0.043), 0.46, 0.12),
        finish("Armor / machined edge", (0.13, 0.14, 0.15), 0.30, 0.68),
        finish("Fan lead / black", (0.018, 0.019, 0.020), 0.46, 0.04),
        finish("Fan lead / red", (0.50, 0.015, 0.009), 0.46, 0.04),
        finish("Fan lead / yellow", (0.59, 0.37, 0.009), 0.46, 0.04),
        finish("Fan lead / blue", (0.012, 0.047, 0.29), 0.46, 0.04),
        finish("Fan / plug", (0.73, 0.72, 0.66), 0.52, 0.06),
    ]

    def surface(rings, slot):
        # Consistent winding in reflected D coordinates; recalc once after build.
        n = len(rings[0])
        base = len(verts)
        verts.extend((x, y, -d) for ring in rings for x, y, d in ring)
        block = [tuple(range(base + n - 1, base - 1, -1))]
        for j in range(len(rings) - 1):
            first = base + n * j
            block.extend(
                (first + i, first + (i + 1) % n, first + n + (i + 1) % n, first + n + i)
                for i in range(n)
            )
        end = base + n * (len(rings) - 1)
        block.append(tuple(range(end, end + n)))
        faces.extend(block)
        slots.extend([slot] * len(block))

    def slab(polygon, low, high, slot=0):
        surface([[(x, y, d) for x, y in polygon] for d in (low, high)], slot)

    def rect(x0, x1, y0, y1, d0, d1, slot=0, bevel=0):
        if x1 <= x0 or y1 <= y0:
            return
        b = min(bevel, (x1 - x0) * 0.4, (y1 - y0) * 0.4)
        ring = (
            [
                (x0 + b, y0),
                (x1 - b, y0),
                (x1, y0 + b),
                (x1, y1 - b),
                (x1 - b, y1),
                (x0 + b, y1),
                (x0, y1 - b),
                (x0, y0 + b),
            ]
            if b
            else [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        )
        slab(ring, d0, d1, slot)

    def disc(x, y, rings, slot):
        surface(
            [
                [
                    (x + r * cos(i * 2 * pi / 48), y + r * sin(i * 2 * pi / 48), d)
                    for i in range(48)
                ]
                for r, d in rings
            ],
            slot,
        )

    # Two support bosses and a thin base, with the L-shaped wing toward the USB jacks.
    for x, y in ((-39.75, 17.75), (18.25, -19.25)):
        disc(x, y, [(2.55, 14.7), (2.75, 15.0), (2.75, 19.35)], 0)
    outline = [
        (-41.8, 16),
        (-37.4, 11.6),
        (-37.4, -19.6),
        (-36.4, -20.75),
        (21.3, -20.75),
        (23, -18.8),
        (23, -15.7),
        (26.15, -13.9),
        (26.15, 8.8),
        (3, 8.8),
        (3, 20.25),
        (-40.3, 20.25),
        (-41.8, 19),
    ]
    slab(outline, 18.1, 19.5)
    cx, cy = -15.55, 1.75
    for j in range(14):
        y = -19.65 + 3.00 * j
        right = 26.1 if -14.0 < y < 8.5 else 22.5 if y < -14 else 2.75
        left = -37.2
        # Cut each blade of the extrusion back to a circular fan well.
        if abs(y - cy) < 16.85:
            dx = sqrt(16.85**2 - (y - cy) ** 2)
            spans = ((left, cx - dx), (cx + dx, right))
        else:
            spans = ((left, right),)
        for a, b in spans:
            rect(a, b, y - 0.42, y + 0.42, 19.3, 28.95, bevel=0.22)
    rect(-36.8, 20.0, -20.72, -18.15, 19.3, 29.1, bevel=0.45)
    disc(cx, cy, [(7.3, 19.6), (7.5, 22.0), (7.5, 26.7), (7.2, 27.05)], 2)
    # The five swept blades have a cambered surface and a thin trailing edge.
    for blade in range(5):
        theta = 2 * pi * blade / 5
        lo, hi = [], []
        for i in range(9):
            f = i / 8
            r = 6.8 + 9.4 * f
            leading = theta + 0.36 * f
            width = 0.7 - 0.11 * f
            row = []
            for side in range(6):
                s = side / 5
                a = leading - width * s
                d = 24.8 + 0.45 * f + 1.4 * (1 - s) + 0.65 * sin(pi * s)
                row.append((cx + r * cos(a), cy + r * sin(a), d))
            hi.append(row)
            lo.append([(x, y, d - 0.42) for x, y, d in row])
        # One watertight shell per blade, with joined patches to avoid facets
        # or internal seams in a close-up.
        start = len(verts)
        for grid in (lo, hi):
            verts.extend((x, y, -d) for row in grid for x, y, d in row)
        side = 9 * 6
        polygons = []
        for i in range(8):
            for k in range(5):
                corner = start + i * 6 + k
                quad = (corner, corner + 6, corner + 7, corner + 1)
                polygons.extend((tuple(reversed(quad)), tuple(v + side for v in quad)))
        rim = (
            [start + k for k in range(6)]
            + [start + i * 6 + 5 for i in range(1, 9)]
            + [start + 48 + k for k in range(4, -1, -1)]
            + [start + i * 6 for i in range(7, 0, -1)]
        )
        for a, b in zip(rim, rim[1:] + rim[:1]):
            polygons.append((a, b, b + side, a + side))
        faces.extend(polygons)
        slots.extend([1] * len(polygons))
    disc(cx, cy, [(2.15, 27.0), (2.1, 27.13)], 1)
    # Thin insulated leads arc from the motor along the fin exit to its own plug.
    path = [
        (-8.8, -4, 24.2),
        (-6.7, -8.6, 25.3),
        (-4.5, -13.0, 26.1),
        (0, -15.0, 26.6),
        (8, -15.2, 26.6),
        (13.5, -15.3, 26.5),
        (17.5, -16.2, 25.5),
        (20.8, -19.5, 22.5),
        (22.0, -21.0, 20.2),
    ]
    for wire in range(4):
        rings = []
        for i, p in enumerate(path):
            v = Vector(p)
            v.y += (wire - 1.5) * 0.68
            tangent = (
                Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(0, i - 1)])
            ).normalized()
            a = tangent.cross(Vector((0, 0, 1))).normalized()
            b = tangent.cross(a).normalized()
            rings.append(
                [
                    tuple(
                        v + 0.34 * (a * cos(2 * pi * k / 9) + b * sin(2 * pi * k / 9))
                    )
                    for k in range(9)
                ]
            )
        surface(rings, 4 + wire)
    rect(20.7, 24.2, -23.7, -20.7, 18.2, 21.0, 8, bevel=0.28)
    mesh = bpy.data.meshes.new("52Pi Armor Lite V5 / fins and fan")
    mesh.from_pydata(verts, [], faces)
    for mat in materials:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", slots)
    # All draw-space (x,y,depth) coordinates above are reflected into device z.
    mesh.flip_normals()
    mesh.update()
    fit_mesh(obj, mesh)


def enrich(objects):
    board(objects)
    cooler(objects["cooler"])
