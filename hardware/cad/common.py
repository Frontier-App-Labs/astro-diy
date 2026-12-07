"""Geometric construction and absolute-deflection tessellation in millimetres."""
from __future__ import annotations

import math

import cadquery as cq
import numpy as np

def box(x0, x1, y0, y1, z0, z1):

    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    z0, z1 = sorted((z0, z1))
    return (cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False)
            .translate((x0, y0, z0)))

def rbox(x0, x1, y0, y1, z0, z1, r):

    b = box(x0, x1, y0, y1, z0, z1)
    r = min(r, (abs(x1 - x0) - 0.01) / 2, (abs(y1 - y0) - 0.01) / 2)
    return b.edges("|Z").fillet(r) if r > 0.01 else b

def cyl(x, y, z0, z1, r):
    z0, z1 = sorted((z0, z1))
    return cq.Workplane("XY").circle(r).extrude(z1 - z0).translate((x, y, z0))

def cyl_axis(p0, p1, r):

    p0, p1 = np.array(p0, float), np.array(p1, float)
    d = p1 - p0
    L = float(np.linalg.norm(d))
    solid = cq.Solid.makeCylinder(r, L, cq.Vector(*p0), cq.Vector(*(d / L)))
    return cq.Workplane("XY").add(solid)

def prism(points_xy, z0, z1):

    z0, z1 = sorted((z0, z1))
    return cq.Workplane("XY").polyline(points_xy).close().extrude(z1 - z0).translate((0, 0, z0))

def prism_yz(points_yz, x0, x1):

    x0, x1 = sorted((x0, x1))
    wp = cq.Workplane("YZ").polyline(points_yz).close().extrude(x1 - x0)
    return wp.translate((x0, 0, 0))

def prism_xz(points_xz, y0, y1):

    y0, y1 = sorted((y0, y1))

    wp = cq.Workplane("XZ").polyline(points_xz).close().extrude(-(y1 - y0))
    return wp.translate((0, y0, 0))

def stadium_xy(cx, cy, length, width, z0, z1, along="x"):

    z0, z1 = sorted((z0, z1))
    L = max(length - width, 0.001)
    wp = cq.Workplane("XY").slot2D(L + width, width, 0 if along == "x" else 90).extrude(z1 - z0)
    return wp.translate((cx, cy, z0))

def union(parts):
    out = None
    for p in parts:
        if p is None:
            continue
        out = p if out is None else out.union(p)
    return out

def lean_matrix(lean_deg: float, origin_counter):

    t = math.radians(lean_deg)
    m = np.eye(4)
    m[:3, 0] = [1, 0, 0]
    m[:3, 1] = [0, math.sin(t), math.cos(t)]
    m[:3, 2] = [0, -math.cos(t), math.sin(t)]
    m[:3, 3] = origin_counter
    return m

def to_mesh(shape, tol=0.03, ang=0.2):

    from OCP.BRepMesh import BRepMesh_IncrementalMesh
    s = shape.val() if isinstance(shape, cq.Workplane) else shape
    if isinstance(shape, cq.Workplane) and len(shape.vals()) > 1:
        s = cq.Compound.makeCompound(shape.vals())
    BRepMesh_IncrementalMesh(s.wrapped, tol, False, ang, True)
    v, f = s.tessellate(tol, ang)
    return np.array([[p.x, p.y, p.z] for p in v], float), np.array(f, int)
