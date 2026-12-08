"""Parametric Astro enclosure and fit gauges. Dimensions are in millimetres.
The screen faces +Z. The shell is drawn in depth coordinates behind the glass
and mirrored into assembly coordinates before export. The heel is designed
in countertop coordinates and transformed into the same assembly.
"""
from __future__ import annotations

import math

import cadquery as cq
import numpy as np
from shapely.geometry import LinearRing, Point, Polygon, box as sbox

import fit as hwmod
from common import box, rbox, cyl, cyl_axis, union, lean_matrix
from fit import H

# Screen lean in degrees from vertical.
LEAN = 35.0
S, C = math.sin(math.radians(LEAN)), math.cos(math.radians(LEAN))
Z0 = 65.5
H_CUT = 8.0
BASE_Z = 2.5
D2C = lean_matrix(LEAN, (0.0, 0.0, Z0))
C2D = np.linalg.inv(D2C)

# Glass clearance per side. Check the ring gauge before changing this.
GLASS_GAP = 0.3
POCKET_W, POCKET_H = H("glass_w") + 2 * GLASS_GAP, H("glass_h") + 2 * GLASS_GAP
POCKET_R = H("glass_corner_r") + GLASS_GAP
WIN_HW, WIN_HH, WIN_R = POCKET_W / 2, POCKET_H / 2, POCKET_R

A0, B0, BULGE_S, BULGE_T = 74.28, 47.75, 1.5, 1.5
RING_R = 16.0
FRONT_Z = -0.1
FRONT_OUT = 1.8
BAND_W = 0.6
LEAD_IN = 0.5
SEAT = H("display_boss_top_depth")
SEAT2 = SEAT + 2.4
RING_GAP = 0.0

# The distributed visor has a flush opening. The optional lip needs its own support plan.
RING_STYLE = "flush"

RING_LIP = {"gap": 0.2, "t": 1.05, "over": 1.0}

TAPER_DEG = 9.0
TAPER = math.tan(math.radians(TAPER_DEG))
WALL = 2.4
WN = WALL / math.cos(math.radians(TAPER_DEG))
D_RIM = 46.0
LID_T = 2.4
D_LID = D_RIM - LID_T
X_EAR = A0 + 0.22
POD = {"y0": -34.8, "y1": 30.3, "rf": 6.0, "x_in": 49.5, "wall": 2.0}

FRAME = {"y0": -30.4, "y1": 26.8, "d0": 13.0, "d1": 43.0, "r": 3.0, "ch": 1.0, "cw": 1.1}
BAY_TOP = 43.0

BAY_COVER = {"t": 2.6, "gap": 0.25, "finger": 1.4, "slit": 0.7, "hook": 0.6, "hook_len": 2.0,
             "span_d": (16.5, 39.5), "split_d": 28.0, "notch": (10.0, 1.2, 1.6)}
FLAP_GAP = 0.4
SPK = dict(hwmod.SPEAKER, x_face=-(X_EAR - 2.0 - 1.0), y=-2.0, d0=SEAT + 2.4)
PAD_T = 2.2

# Diameters for M3 printed threads, clearance holes and head relief.
PILOT, CLEAR, HEAD = 2.9, 3.4, 6.8

RING_SCREWS = [(-50.0, 42.3, 1), (50.0, 42.3, 1), (-53.0, -42.3, -1), (53.0, -42.3, -1)]
RING_HEAD = 6.2
LID_SCREWS = [(-62.0, 32.0), (62.0, 32.0)]

HEEL_POSTS = [(-44.5, -39.5), (44.5, -39.5)]

HEEL_BOSS = {"r": 3.9, "cb": 4.2, "post": 5.5, "floor": 4.2, "head": -1.8}
GRILLE = {"x0": -48.0, "x1": 29.5, "y0": -17.75, "y1": 27.0, "r": 6.0}

LORA_OPENING = (-48.4, 24.0, -45.0, 3.5)

HEEL_FRONT = -16.0
HEEL_RF, HEEL_RB = 18.5, 8.0

HEEL_TOE_X = float(__import__("os").environ.get("ASTRO_TOE_X", "62.0"))
HEEL_FLARE = {"y": 4.0, "r": 12.0, "fillet": 4.0}
D_TOP = 64.8

ARC_R = 38.0
SOLE_BACK = 20.0

CLIP = {"yc": 41.0, "zc": 7.0, "r": 2.65, "throat": 4.0, "r2": 1.85, "throat2": 2.8, "x1": -64.0}
BACK_GAP = {"x": 58.0, "z1": 8.5}
BACK_GRILLE = {"x0": -46.0, "x1": 46.0, "z0": 15.5, "z1": 32.0, "r": 3.0, "pitch": 4.0, "slot": 2.4}
BAND = {"z": 12.0, "in": 1.5}
POD_EDGE = 1.5

HEEL_TABS = {"foot_r": 4.4, "r": 5.0, "gap": 1.1, "floor": 1.6, "arm_d0": 48.7, "d1": 52.0}

LAP = {"gap": 1.0, "i0": 1.55, "i1": 2.35, "len": 1.8, "skin": 1.0, "end": 0.6}

def shell_inset(d):
    return max(d - SEAT, 0.0) * TAPER

def yline(h, d):

    return (d * S - (Z0 - h)) / C

def c2D(X, Yc, Zc):

    return X, S * Yc + C * (Zc - Z0), C * Yc - S * (Zc - Z0)

def D2c(y, d):

    return S * y + C * d, Z0 + C * y - S * d

def below(h):

    pts = [(yline(h, -150), -150), (yline(h, 350), 350), (-600, 350), (-600, -150)]
    return cq.Workplane("YZ").polyline(pts).close().extrude(800).translate((-400, 0, 0))

def counter_to_D(wp):

    dev = wp.translate((0, 0, -Z0)).rotate((0, 0, 0), (1, 0, 0), -(90.0 - LEAN))
    return dev.mirror("XY")

def lozenge_wire(inset, d):
    a, b, r = A0 - inset, B0 - inset, max(RING_R - inset, 2.0)
    wp = (cq.Workplane("XY").workplane(offset=d).moveTo(-a, -b)
          .threePointArc((0, -b - BULGE_T), (a, -b))
          .threePointArc((a + BULGE_S, 0), (a, b))
          .threePointArc((0, b + BULGE_T), (-a, b))
          .threePointArc((-a - BULGE_S, 0), (-a, -b)).close())
    face = cq.Face.makeFromWires(wp.val())
    solid = cq.Workplane("XY").add(cq.Solid.extrudeLinear(face, cq.Vector(0, 0, 1)))
    solid = solid.edges("|Z").fillet(r)
    return solid.faces("<Z").wires().val()

def loz(d0, d1, i0, i1):

    return cq.Workplane("XY").add(cq.Solid.makeLoft([lozenge_wire(i0, d0), lozenge_wire(i1, d1)], True))

def shell(d0, d1, extra=0.0):

    return loz(d0, d1, shell_inset(d0) + extra, shell_inset(d1) + extra)

def prism_yd(y0, y1, d0, d1, rf, rb, x0, x1):

    k = math.sqrt(0.5)
    wp = cq.Workplane("YZ").moveTo(y0 + rf, d0)
    cur = [y0 + rf, d0]

    def line(wp, y, d):
        if math.hypot(y - cur[0], d - cur[1]) > 1e-6:
            wp = wp.lineTo(y, d)
        cur[:] = [y, d]
        return wp

    def arc(wp, mid, end):
        cur[:] = list(end)
        return wp.threePointArc(mid, end)

    wp = line(wp, y1 - rf, d0)
    if rf > 0:
        wp = arc(wp, (y1 - rf + rf * k, d0 + rf - rf * k), (y1, d0 + rf))
    wp = line(wp, y1, d1 - rb)
    if rb > 0:
        wp = arc(wp, (y1 - rb + rb * k, d1 - rb + rb * k), (y1 - rb, d1))
    wp = line(wp, y0 + rb, d1)
    if rb > 0:
        wp = arc(wp, (y0 + rb - rb * k, d1 - rb + rb * k), (y0, d1 - rb))
    wp = line(wp, y0, d0 + rf)
    if rf > 0:
        wp = arc(wp, (y0 + rf - rf * k, d0 + rf - rf * k), (y0 + rf, d0))
    x0, x1 = sorted((x0, x1))
    return wp.close().extrude(x1 - x0).translate((x0, 0, 0))

def frame_chamfer(sx, y0, y1, d0, d1, r, ch, d_lo=None, d_hi=None, cw=None):

    cw = ch if cw is None else cw
    x_out = sx * (X_EAR + 0.01)
    x_in = sx * (X_EAR - ch)
    big = prism_yd(y0 - cw, y1 + cw, d0 - cw, d1 + cw, r + cw, r + cw, x_out, x_out + sx * 0.001)
    small = prism_yd(y0, y1, d0, d1, r, r, x_in, x_in + sx * 0.001)
    w_big = big.faces(">X" if sx > 0 else "<X").wires().val()
    w_small = small.faces("<X" if sx > 0 else ">X").wires().val()
    cut = cq.Workplane("XY").add(cq.Solid.makeLoft([w_big, w_small], True))
    if d_lo is not None or d_hi is not None:
        cut = cut.intersect(box(-200, 200, -200, 200, -50 if d_lo is None else d_lo, 200 if d_hi is None else d_hi))
    return cut

def frame_groove(sx, d_lo=None, d_hi=None):

    F = FRAME
    outer = frame_chamfer(sx, F["y0"], F["y1"], F["d0"], F["d1"], F["r"], F["ch"], d_lo=d_lo, d_hi=d_hi, cw=F["cw"])
    wi = 1.2
    x_face, x_floor = sx * (X_EAR + 0.02), sx * (X_EAR - F["ch"] - 0.02)
    small = prism_yd(F["y0"] + wi, F["y1"] - wi, F["d0"] + wi, F["d1"] - wi, F["r"] - wi, F["r"] - wi,
                     x_face, x_face + sx * 0.001)
    big = prism_yd(F["y0"] - 0.02, F["y1"] + 0.02, F["d0"] - 0.02, F["d1"] + 0.02, F["r"] + 0.02, F["r"] + 0.02,
                   x_floor, x_floor + sx * 0.001)
    w_small = small.faces(">X" if sx > 0 else "<X").wires().val()
    w_big = big.faces("<X" if sx > 0 else ">X").wires().val()
    field = cq.Workplane("XY").add(cq.Solid.makeLoft([w_small, w_big], True))
    return outer.cut(field)

def flap_place():

    F = FRAME
    return box(X_EAR - POD["wall"] - 0.5, 80.0, F["y0"] - FLAP_GAP / 2, F["y1"] + FLAP_GAP / 2, BAY_TOP, D_RIM + 1)

def ear_tails(sx):

    F = FRAME
    xo = sx * X_EAR
    xa, xb = sorted((xo - sx * 0.5, xo + sx * 1.0))
    return union([box(xa, xb, y - 0.2, y + 0.2, F["d1"] - F["r"], D_RIM + 1) for y in (F["y0"], F["y1"])])

def pod_edges(d0, d1, top_only=False):

    c, cuts = POD_EDGE, []
    for sx in (-1, 1):
        xo = sx * X_EAR
        for yo, sy in ((POD["y1"], 1), (POD["y0"], -1)):
            if top_only and sy < 0:
                continue
            tri = (cq.Workplane("XY").polyline([(xo + sx * 0.01, yo + sy * 0.01), (xo - sx * c, yo + sy * 0.01),
                                                (xo + sx * 0.01, yo - sy * c)]).close()
                   .extrude(d1 - d0).translate((0, 0, d0)))
            cuts.append(tri)
    return union(cuts)

def outline_x(y, inset):

    w = lozenge_wire(inset, 0.0)
    best = -1e9
    for e in w.Edges():
        pts = [e.positionAt(t) for t in np.linspace(0.0, 1.0, 240)]
        for p, q in zip(pts[:-1], pts[1:]):
            if (p.y - y) * (q.y - y) <= 0 and abs(q.y - p.y) > 1e-9:
                best = max(best, p.x + (q.x - p.x) * (y - p.y) / (q.y - p.y))
    return best

def ear_low_line():

    y = POD["y0"]
    while outline_x(y, 0.0) > X_EAR and y > POD["y0"] - 8.0:
        y -= 0.05
    return y + 0.025

def pod_bottom_edges(d0, d1):

    def prot(d):
        return X_EAR - outline_x(POD["y0"], shell_inset(d))
    d_a = SEAT
    while prot(d_a) < 0.3:
        d_a += 0.25
    ds = [d_a] + [float(v) for v in np.arange(d_a + 2.0, 33.0, 2.5)]
    cs = [min(POD_EDGE, max(0.5 * prot(d), 0.15)) for d in ds]
    cuts = []
    for sx in (-1, 1):
        xo, yo = sx * X_EAR, POD["y0"]

        def tri(c):
            return [(xo + sx * 0.01, yo - 0.01), (xo - sx * c, yo - 0.01), (xo + sx * 0.01, yo + c)]
        wires = [cq.Workplane("XY").workplane(offset=d).polyline(tri(c)).close().wires().val()
                 for d, c in zip(ds, cs)]
        cuts.append(cq.Workplane("XY").add(cq.Solid.makeLoft(wires, True)))
        cuts.append(cq.Workplane("XY").workplane(offset=ds[-1]).polyline(tri(cs[-1])).close().extrude(d1 - ds[-1]))
    return union(cuts)

def pod(sx, d0, d1, rf, rb):

    x0, x1 = sx * POD["x_in"], sx * (X_EAR + 0.5)
    return prism_yd(POD["y0"], POD["y1"], d0, d1, rf, rb, x0, x1)

def facet(sx, d0, d1):

    return prism_yd(POD["y0"] - 0.01, POD["y1"] + 0.01, d0, d1, 0.0, 0.0, sx * X_EAR, sx * 90.0)

def lap_flap_zone(grow=0.0):

    F = FRAME
    return box(X_EAR - POD["wall"] - 1.2, 80.0, F["y0"] - FLAP_GAP / 2 - 0.3 - grow,
               F["y1"] + FLAP_GAP / 2 + 0.3 + grow, D_RIM - 1.0, D_RIM + 3.0)

def pod_corner_cut(sx, k, d0, d1):

    xo, yt = sx * X_EAR, POD["y1"]

    tri = [(sx * (X_EAR - k), yt), (xo + sx * 5.0, yt - k - 5.0), (xo + sx * 5.0, yt)]
    return cq.Workplane("XY").workplane(offset=d0).polyline(tri).close().extrude(d1 - d0)

def pods_zone():

    return box(-200, 200, POD["y0"] - 0.6, POD["y1"] + 0.6, -10, 100)

def teardrop_d(x, y, d0, d1, r, sg=1, cap=None):

    k = math.sqrt(0.5)
    prof = (cq.Workplane("XY").workplane(offset=d0).center(x, y).circle(r).extrude(d1 - d0))
    tip = (cq.Workplane("XY").workplane(offset=d0)
           .polyline([(x - r * k, y + sg * r * k), (x, y + sg * r / k), (x + r * k, y + sg * r * k), (x, y)]).close()
           .extrude(d1 - d0))
    if cap is not None:
        y0, y1 = sorted((y - sg * (r + 1.0), y + sg * cap))
        tip = tip.intersect(box(x - r - 1.0, x + r + 1.0, y0, y1, d0 - 1.0, d1 + 1.0))
    return prof.union(tip)

def ring_driver(x, yh, sg, r=2.5, to_rim=False):

    pt, u = screw_axis(x, yh, sg)
    t0 = pt - u * 3.2
    tmax = ((D_RIM + 1.0 if to_rim else D_LID - 1.0) - pt[2]) / -u[2]
    if to_rim:
        if yh < 0:
            return slot_down(tuple(t0), tuple(pt - u * tmax), r, 8.0, d_from=chin_edge_d(abs(x) + r) + 0.6)
        return cyl_axis(tuple(t0), tuple(pt - u * tmax), r)
    for t in np.arange(0.0, tmax, 0.5):
        q = pt - u * t
        if q[1] < yline(H_CUT + 3.4, q[2]):
            tmax = t
            break
    return cyl_axis(tuple(t0), tuple(pt - u * tmax), r)

def slot_down(p0, p1, r, down, d_from=None):

    x = p0[0]
    a = cyl_axis(p0, p1, r)
    b = cyl_axis((x, p0[1] - down, p0[2]), (x, p1[1] - down, p1[2]), r)
    slab = (cq.Workplane("YZ").polyline([(p0[1], p0[2]), (p1[1], p1[2]), (p1[1] - down, p1[2]),
                                         (p0[1] - down, p0[2])]).close()
            .extrude(2 * r).translate((x - r, 0, 0)))
    ext = b.union(slab)
    if d_from is not None:
        ext = ext.intersect(box(-200, 200, -200, 200, d_from, 400))
    return a.union(ext)

def chin_edge_d(x):

    s_ = BULGE_T
    a_ = A0 - shell_inset(38.0)
    k = x * x * 2 * s_ / (a_ * a_ + s_ * s_) / 2

    return (-(B0 + s_) + k - SEAT * TAPER - (H_CUT - Z0) / C) / (S / C - TAPER)

def screen_driver(k, r=2.5, full=False):

    x, y = H(f"display_corner_{k}_x"), H(f"display_corner_{k}_y")
    d0, d1 = SEAT2 + hwmod.SCREEN_SCREW_HEAD[1] + 0.4, (D_RIM + 1.0 if full else D_LID - 1.0)
    if not full:
        for d in np.arange(d0, d1, 0.5):
            if y < yline(H_CUT + 3.4, d):
                d1 = d
                break
    return cyl(x, y, d0, d1, r)

def screw_axis(x, yh, sg):

    t = math.radians(TAPER_DEG)
    u = np.array([0.0, sg * math.sin(t), -math.cos(t)])
    return np.array([x, yh, SEAT2]), u

def heel_screw_lines():

    return [(x, y, (Z0 - H_CUT + y * C) / S) for x, y in HEEL_POSTS]

def head_env(grow=0.0):

    ring_env = loz(-FRONT_OUT - grow, SEAT + 0.01, -grow, -grow)
    body_env = loz(SEAT, D_RIM + grow, -grow, shell_inset(D_RIM) - grow)
    for sx in (-1, 1):
        p = prism_yd(POD["y0"] - grow, POD["y1"] + grow, SEAT, D_RIM + grow, POD["rf"], 0.0,
                     sx * POD["x_in"], sx * (X_EAR + grow))
        body_env = body_env.union(p)
    return ring_env.union(body_env).cut(below(H_CUT))

def rim_prism(inset=0.0, d0=None):

    d0 = D_RIM - 0.01 if d0 is None else d0
    p = loz(d0, 260, shell_inset(D_RIM) + inset, shell_inset(D_RIM) + inset)
    for sx in (-1, 1):
        p = p.union(prism_yd(POD["y0"] + inset, POD["y1"] - inset, d0, 260, 0.0, 0.0,
                             sx * POD["x_in"], sx * (X_EAR - inset)))
    return p

def notch_roof(x0, x1, y_in, y_out, d_in, d_back, flat=0.0, deg=40.0):

    d_out = d_in + (y_out - y_in - flat) / math.tan(math.radians(deg))
    pts = [(y_in - 0.5, d_in), (y_in + flat, d_in), (y_out, d_out), (y_out, d_back), (y_in - 0.5, d_back)]
    return yz_prism(pts, x0, x1)

# Visor, glass pocket and screw bosses.
def ring():
    r = loz(-FRONT_OUT, SEAT - RING_GAP, 0, 0)

    lp = RING_LIP
    d_lip_back, d_lip_front = -lp["gap"], -lp["gap"] - lp["t"]
    if RING_STYLE == "lip":
        r = r.cut(rbox(-POCKET_W / 2, POCKET_W / 2, -POCKET_H / 2, POCKET_H / 2, d_lip_back, SEAT + 1, POCKET_R))
        lw, lh = H("glass_w") / 2 - lp["over"], H("glass_h") / 2 - lp["over"]
        lr = max(POCKET_R - 0.3 - lp["over"], 0.8)
        r = r.cut(rbox(-lw, lw, -lh, lh, -FRONT_OUT - 1, d_lip_back + 0.01, lr))
        r = r.cut(rbox(-POCKET_W / 2, POCKET_W / 2, -POCKET_H / 2, POCKET_H / 2, -FRONT_OUT - 1, d_lip_front, POCKET_R))
    else:
        r = r.cut(rbox(-POCKET_W / 2, POCKET_W / 2, -POCKET_H / 2, POCKET_H / 2, -FRONT_OUT - 1, SEAT + 1, POCKET_R))
    yp = POCKET_H / 2

    r = r.cut(notch_roof(-25.8, 2.1, yp, H("glass_h") / 2 + 2.4, -FRONT_Z + 0.8, SEAT + 1, flat=0.4))

    r = r.cut(notch_roof(-41.5, -22.5, yp, yp + 1.6, SEAT - 1.4 - 1.6 * 1.192, SEAT + 1))

    xi, xo = -POCKET_W / 2 + 0.1, -POCKET_W / 2 - 1.1
    prof = [(xi + 0.5, 5.5), (xi, 5.5), (xo, 5.5 + (xi - xo) / math.tan(math.radians(40.0))), (xo, SEAT + 1),
            (xi + 0.5, SEAT + 1)]
    r = r.cut(cq.Workplane("XZ").polyline(prof).close().extrude(-4.4).translate((0, SPK["y"] - 2.2, 0)))

    o0, o1, d_band = BAND_W, BAND_W + (FRONT_OUT - FRONT_Z), -FRONT_Z
    if RING_STYLE == "lip":
        o0, o1, d_band = 0.0, FRONT_OUT + d_lip_front, d_lip_front
    b0 = rbox(-WIN_HW - o0, WIN_HW + o0, -WIN_HH - o0, WIN_HH + o0, 0, 1, WIN_R + o0).faces("<Z").wires().val()
    b1 = rbox(-WIN_HW - o1, WIN_HW + o1, -WIN_HH - o1, WIN_HH + o1, 0, 1, WIN_R + o1).faces("<Z").wires().val()
    bez = cq.Solid.makeLoft([b1.translate(cq.Vector(0, 0, -FRONT_OUT - 0.001)),
                             b0.translate(cq.Vector(0, 0, d_band))], True)
    r = r.cut(cq.Workplane("XY").add(bez))

    r = r.cut(loz(-FRONT_OUT, -FRONT_OUT + 1.07, 0, 0).cut(loz(-FRONT_OUT, -FRONT_OUT + 1.07, 0.9, 0)))

    r = r.cut(loz(SEAT - RING_GAP - 1.1, SEAT - RING_GAP, 0, 0)
              .cut(loz(SEAT - RING_GAP - 1.1, SEAT - RING_GAP + 0.001, 0, 1.0)))

    for sx in (-1, 1):
        xr = X_EAR - 1.0
        bev = (cq.Workplane("XZ").polyline([(sx * xr, SEAT + 0.01), (sx * 90.0, SEAT + 0.01),
                                            (sx * 90.0, SEAT - (90.0 - xr) / math.tan(math.radians(42.0)))])
               .close().extrude(-140.0).translate((0, -70.0, 0)))
        r = r.cut(bev)

    l0 = rbox(-WIN_HW - LEAD_IN, WIN_HW + LEAD_IN, -WIN_HH - LEAD_IN, WIN_HH + LEAD_IN, 0, 1,
              WIN_R + LEAD_IN).faces("<Z").wires().val()
    l1 = rbox(-WIN_HW, WIN_HW, -WIN_HH, WIN_HH, 0, 1, WIN_R).faces("<Z").wires().val()
    lead = cq.Solid.makeLoft([l1.translate(cq.Vector(0, 0, SEAT - RING_GAP - 0.6)),
                              l0.translate(cq.Vector(0, 0, SEAT - RING_GAP + 0.001))], True)
    r = r.cut(cq.Workplane("XY").add(lead))
    for x, yh, sg in RING_SCREWS:
        p, u = screw_axis(x, yh, sg)
        ps = p + u * ((SEAT2 - SEAT) / -u[2])

        r = r.cut(cyl_axis(tuple(ps - u * 0.5), tuple(ps + u * 9.0), PILOT / 2))
    return r

def window_cuts():
    cuts = []

    cuts.append(rbox(-48.0, 51.0, -41.0, 28.5, SEAT - 1, SEAT2 + 0.01, 3.0))

    cuts.append(box(-27.0, 3.0, 26.0, 42.0, SEAT - 1, SEAT2 + 0.01))
    cuts.append(box(-41.5, -22.5, 26.0, 43.0, SEAT - 1, SEAT2 + 0.01))

    cuts.append(box(7.0, 13.5, 27.5, 29.4, SEAT - 1, SEAT2 + 0.01))

    cuts.append(box(H("display_speaker_header_x_min") - 1.5, H("display_speaker_header_x_max") + 1.5,
                    H("display_speaker_header_y_min") - 1.5, H("display_speaker_header_y_max") + 1.0,
                    SEAT - 1, SEAT2 + 0.01))
    return union(cuts)

def screen_mounts():

    top, back = H("display_boss_top_depth"), hwmod.MOUNT_BACK
    tabs, cuts = [], []
    for k, (ex, ey) in {"A": (-1, -1), "B": (-1, 0), "C": (0, 1), "D": (0, -1)}.items():
        x, y = H(f"display_corner_{k}_x"), H(f"display_corner_{k}_y")
        r = 4.0
        pad = cyl(x, y, top, back, r)

        xs = sorted((x, ex * (POCKET_W / 2 + 0.8))) if ex else (x - 3.0, x + 3.0)
        ys = sorted((y, ey * (POCKET_H / 2 + 0.8))) if ey else (y - 3.0, y + 3.0)
        arm = box(xs[0], xs[1], ys[0], ys[1], top, back)
        tabs.append(pad.union(arm))
        cuts.append(cyl(x, y, top - 1, back + 0.01, 1.4))
    return union(tabs), union(cuts)

def screw_head_pockets():

    return union([cyl(H(f"display_corner_{k}_x"), H(f"display_corner_{k}_y"), SEAT - 0.01, SEAT2 + 1,
                      SCREW_HEAD_POCKET / 2) for k in "ABCD"])

SCREW_HEAD_POCKET = 5.6
SCREEN_HOLE = 3.2

def speaker_seat():

    L, W, T = H("speaker_body_l"), H("speaker_body_w"), H("speaker_body_h")
    xf, yc, d0 = SPK["x_face"], SPK["y"], SPK["d0"]
    xb = xf + T
    gx = -(X_EAR - 2.0)
    land = box(gx - 0.01, xf, yc - W / 2, yc + W / 2, SEAT, d0 + L)
    land = land.cut(cyl_axis((gx - 1, yc, d0 + L / 2), (xf + 1, yc, d0 + L / 2), H("speaker_driver_opening_d") / 2))
    add = [land]
    dm = d0 + L / 2
    for sign in (1, -1):
        ys = yc + sign * (W / 2 + 0.6)
        y0, y1 = sorted((ys, ys + sign * 1.6))
        add.append(box(xf + 2.0, xb - 1.0, y0, y1, SEAT2 - 0.01, dm - 6.5 - 1.2))
    xs = xb + PAD_T
    stop = box(xs, xs + 2.4, yc - 7.5, yc + 7.5, SEAT2 - 0.01, dm + 8.0)

    lead = (cq.Workplane("XZ").polyline([(xs - 0.01, dm + 8.01), (xs + 1.6, dm + 8.01), (xs - 0.01, dm + 2.5)])
            .close().extrude(-20).translate((0, yc - 10, 0)))
    add.append(stop.cut(lead))
    but = (cq.Workplane("XZ").polyline([(xs + 2.39, SEAT2 - 0.01), (xs + 2.95, SEAT2 - 0.01), (xs + 2.39, dm + 4.0)])
           .close().extrude(-6.0).translate((0, yc - 3.0, 0)))
    add.append(but)
    return union(add)

def ear_grille():

    m = FRAME["cw"] + 2.0
    y_lo, y_hi = FRAME["y0"] + m, FRAME["y1"] - m
    yc = SPK["y"]
    k0 = math.ceil((y_lo + 1.2 - yc) / 4.0)
    k1 = math.floor((y_hi - 1.2 - yc) / 4.0)
    return [yc + 4.0 * k for k in range(k0, k1 + 1)], FRAME["d0"] + m, FRAME["d1"] - m

def ear_slots():

    ys, d_lo, d_hi = ear_grille()
    return union([prism_yd(y - 1.2, y + 1.2, d_lo, d_hi, 1.2, 1.2, -X_EAR - 1.0, SPK["x_face"] + 0.01) for y in ys])

# Display seat, shell walls, speaker cradle and port bay.
def bay_cover():
    """Removable port grille with four sprung hooks and a rear release notch. Print outer face up."""
    F, c = FRAME, BAY_COVER
    xo, xb = X_EAR, X_EAR - c["t"]
    k = math.tan(math.radians(44.0))
    x_seat = X_EAR - F["ch"]                      # the chamfer's inner edge, where the cover rests
    x_low = x_seat - c["gap"] / k                 # where the seat meets the plate's sides
    g = c["gap"]

    def rr(off, x0, x1):
        return prism_yd(F["y0"] - off, F["y1"] + off, F["d0"] - off, F["d1"] + off, F["r"] + off, F["r"] + off,
                        x0, x1)

    def wire(off, x):
        return rr(off, x, x + 0.001).faces("<X").wires().val()

    def loft(off0, x0, off1, x1):
        return cq.Workplane("XY").add(cq.Solid.makeLoft([wire(off0, x0), wire(off1, x1)], True))

    # the blank: its back edge broken 0.5 x 0.6 (no elephant's foot; clear of the bay's floor at d 13.2),
    # straight sides, then the seat out to the face
    # the seat stops 0.8 under the face and rises square to it: no knife edge round the face (the rim stays
    # 0.8 thick), and the frame's chamfer shows as a 0.9 shadow line round the cover
    x_top = xo - 0.8
    n_top = -g + k * (x_top - x_low)
    cov = (loft(-g - 0.5, xb, -g, xb + 0.6).union(rr(-g, xb + 0.6 - 0.001, x_low + 0.001))
           .union(loft(-g, x_low, n_top, x_top)).union(rr(n_top, x_top - 0.001, xo)))
    ys, d_lo, d_hi = ear_grille()                 # the speaker ear's slots, on the same lines
    cov = cov.cut(union([prism_yd(y - 1.2, y + 1.2, d_lo, d_hi, 1.2, 1.2, xb - 1.0, xo + 1.0) for y in ys]))
    da, db = c["span_d"]
    hs = c["slit"] / 2
    for sg, ye in ((1, F["y1"]), (-1, F["y0"])):  # the top and bottom (short) edges
        n_in = ye - sg * (g + c["finger"])        # the fingers' inner face
        n_slit = n_in - sg * c["slit"]
        cov = cov.cut(box(xb - 1.0, xo + 1.0, min(n_in, n_slit), max(n_in, n_slit), da, db))
        y_out = ye + sg * 3.0
        cov = cov.cut(box(xb - 1.0, xo + 1.0, min(n_slit, y_out), max(n_slit, y_out),
                          c["split_d"] - hs, c["split_d"] + hs))
        # the hooks at the fingers' free ends: a 45 degree wedge from the back face, reaching c["hook"]
        # past the opening's edge, its face touching the wall's inner edge (n 0, x X_EAR - 2.0) when seated
        h, w = c["hook"], g + 0.65
        # (its tip a 0.1 flat, so it is no knife edge on the plate; the face is on the same line)
        prof = [(ye - sg * w, xb), (ye + sg * (h - 0.1), xb), (ye + sg * (h - 0.1), xb + 0.1),
                (ye - sg * g, xb + h + g), (ye - sg * w, xb + h + g)]
        for d0_, d1_ in ((c["split_d"] - hs - c["hook_len"], c["split_d"] - hs),
                         (c["split_d"] + hs, c["split_d"] + hs + c["hook_len"])):
            # the profile in (x, y), extruded along d
            wedge = (cq.Workplane("XY").polyline([(x, y) for y, x in prof]).close()
                     .extrude(d1_ - d0_).translate((0, 0, d0_)))
            cov = cov.union(wedge)
    nw, nd, nr = c["notch"]                       # the nail notch: back edge, middle, nd deep from the face
    yc = (F["y0"] + F["y1"]) / 2
    cov = cov.cut(prism_yd(yc - nw / 2, yc + nw / 2, F["d1"] - g - nr, F["d1"] + 3.0, 1.0, 0.0, xo - nd, xo + 1.0))
    # the back corners and edge: the frame there is mostly the lid's flap (its front face FLAP_GAP behind the
    # opening's line), and the flap's place varies with its own seam. There the seat steps in, 0.25 square to
    # the chamfer, so the cover rests on the body alone
    sh = 0.25 / math.cos(math.radians(44.0))           # in the plane, for 0.25 square to the seat
    x_a = x_low + sh / k                               # where the narrower seat meets the plate's sides
    narrow = loft(-g, x_a, n_top - sh, x_top).union(rr(n_top - sh, x_top - 0.001, xo + 0.001))
    strip = box(x_a, xo + 1.0, -100.0, 100.0, F["d1"] - F["r"], F["d1"] + 6.0)
    return cov.cut(strip.cut(narrow))


def body():
    outer = shell(SEAT, D_RIM)
    for sx in (-1, 1):
        outer = outer.union(pod(sx, SEAT, D_RIM, POD["rf"], 0.0))
    for sx in (-1, 1):
        outer = outer.cut(facet(sx, SEAT - 1, D_RIM + 1))
    env = outer

    inner = cq.Workplane("XY").add(cq.Solid.makeLoft([
        lozenge_wire(WN + 1.0 + shell_inset(SEAT2), SEAT2),
        lozenge_wire(WN + shell_inset(SEAT2 + 6.0), SEAT2 + 6.0),
        lozenge_wire(WN + shell_inset(D_RIM + 1), D_RIM + 1)], True))
    b = outer.cut(inner)
    w = POD["wall"]
    for sx in (-1, 1):
        b = b.cut(prism_yd(POD["y0"] + w, POD["y1"] - w, SEAT2, D_RIM + 1, POD["rf"] - w, 0.0,
                           sx * 40.0, sx * (X_EAR - w)))
    b = b.cut(window_cuts())

    F = FRAME

    b = b.cut(frame_groove(-1))
    b = b.union(speaker_seat())

    b = b.cut(box(SPK["x_face"] + 2.3, -47.9, SPK["y"] - 1.8, SPK["y"] + 1.8, SEAT - 1, SPK["d0"] + 0.01))
    b = b.cut(ear_slots())

    by0, by1 = POD["y0"] + w, POD["y1"] - w
    b = b.cut(prism_yd(F["y0"], F["y1"], F["d0"], BAY_TOP, F["r"], F["r"], X_EAR - w - 0.5, 80.0))
    b = b.cut(frame_chamfer(1, F["y0"], F["y1"], F["d0"], F["d1"], F["r"], F["ch"], cw=F["cw"]))

    b = b.cut(box(50.0, X_EAR - w, by0, by1, SEAT - 1, SEAT2 + 0.01))
    for y0, y1 in ((by1, POD["y1"]), (POD["y0"], by0)):
        b = b.union(box(50.0, X_EAR - w, y0, y1, SEAT2 - 0.01, D_LID).intersect(env))

    b = b.union(box(-(X_EAR - w), -50.0, POD["y0"], POD["y0"] + w, SEAT2 - 0.01, D_LID).intersect(env))

    b = b.cut(box(60.0, X_EAR - w, by0, -22.0, SEAT2 - 0.01, SEAT2 + 4.5))

    floor = box(57.5, X_EAR - w - 0.5, -27.0, 8.75, SEAT, 13.2).union(box(56.7, X_EAR - w - 0.5, by0 - 0.5, -26.99, SEAT, 13.2))
    b = b.union(floor)
    b = b.union(box(57.2, 59.2, -10.75, 8.5, 13.19, 21.7))

    for x, y in LID_SCREWS:
        post = cyl(x, y, SEAT2 - 0.01, D_LID, 3.5)
        post = post.union(box(min(x, x + math.copysign(14, x)), max(x, x + math.copysign(14, x)),
                              y - 1.2, y + 1.2, SEAT2 - 0.01, D_LID - 2.0))
        b = b.union(post.intersect(env))
        b = b.cut(cyl(x, y, D_LID - 11.0, D_LID + 1, PILOT / 2))
    hb = HEEL_BOSS
    for x, y, dc in heel_screw_lines():

        post = cyl(x, y, SEAT, dc + 3.0, hb["post"])
        post = post.union(box(x - 3.0, x + 3.0, y - 10.0, y, SEAT, dc + 3.0))
        b = b.union(post.intersect(env))

    for x, yh, sg in RING_SCREWS:
        p, u = screw_axis(x, yh, sg)
        b = b.cut(cyl_axis(tuple(p - u * 1.0), tuple(p + u * 3.0), 1.8))

        b = b.union(cyl_axis(tuple(p + u * 0.5), tuple(p - u * 0.9), RING_HEAD / 2 + 1.2).intersect(env))
        b = b.cut(cyl_axis(tuple(p - u * 2.5), tuple(p + u * 3.0), 1.8))
        b = b.cut(cyl_axis(tuple(p - u * 0.9), tuple(p - u * 8.0), RING_HEAD / 2))

    foot = env.intersect(below(H_CUT + 3.5)).cut(shell(SEAT2, D_RIM + 1, WN + 5.0))
    for sx in (-1, 1):
        foot = foot.cut(prism_yd(POD["y0"] + w, POD["y1"] - w, SEAT2, D_RIM + 1, POD["rf"] - w, 0.0,
                                 sx * 40.0, sx * (X_EAR - w)))
    for x, yh, sg in RING_SCREWS:
        pt, u = screw_axis(x, yh, sg)
        foot = foot.cut(slot_down(tuple(pt), tuple(pt - u * 45.0), 3.3, 8.0, d_from=chin_edge_d(abs(x) + 3.3) + 0.6))
    b = b.union(foot)

    y_low = ear_low_line()

    for sx in (-1, 1):
        b = b.cut(box(min(sx * X_EAR, sx * 90.0), max(sx * X_EAR, sx * 90.0), y_low, POD["y0"] + 0.01, SEAT - 1, D_RIM + 1))
    ears_front = union([box(min(sx * (X_EAR - 1.6), sx * 90.0), max(sx * (X_EAR - 1.6), sx * 90.0),
                            y_low, POD["y1"], SEAT - 1, SEAT + 2) for sx in (-1, 1)])
    b = b.cut(shell(SEAT, SEAT + 1.19).cut(loz(SEAT, SEAT + 1.19, 1.0, shell_inset(SEAT + 1.19))).cut(ears_front))
    for sx in (-1, 1):
        xo = sx * X_EAR
        wedge = (cq.Workplane("XZ").polyline([(xo + sx * 0.01, SEAT - 0.01), (xo - sx * 1.0, SEAT - 0.01),
                                              (xo + sx * 0.01, SEAT + 1.19)]).close()
                 .extrude(-(POD["y1"] - y_low)).translate((0, y_low, 0)))
        b = b.cut(wedge)
    b = b.cut(shell(D_RIM - 0.3, D_RIM).cut(loz(D_RIM - 0.3, D_RIM + 0.001, shell_inset(D_RIM - 0.3), shell_inset(D_RIM) + 0.3))
              .cut(pods_zone()))

    b = b.cut(pod_edges(SEAT - 1, D_RIM + 1, top_only=True).cut(shell(SEAT - 1, D_RIM + 1)))
    b = b.cut(pod_bottom_edges(SEAT - 1, D_RIM + 1))
    for sx in (-1, 1):
        xo = sx * X_EAR
        wedge = (cq.Workplane("XZ").polyline([(xo + sx * 0.01, D_RIM + 0.01), (xo - sx * 0.3, D_RIM + 0.01),
                                              (xo + sx * 0.01, D_RIM - 0.3)]).close()
                 .extrude(-(POD["y1"] - POD["y0"] + 2)).translate((0, POD["y0"] - 1, 0)))
        b = b.cut(wedge)

    b = b.cut(flap_place())
    b = b.cut(ear_tails(-1))

    for x, yh, sg in RING_SCREWS:
        b = b.cut(ring_driver(x, yh, sg, 3.3, to_rim=True))
    for k in "ABCD":
        b = b.cut(screen_driver(k, 2.6, full=True))

    ax, ay, ad = hwmod.adapter_socket_centre()
    pp = hwmod.PSU_PLUG
    b = b.cut(box(ax - pp["w"] / 2 - 1.05, ax + pp["w"] / 2 + 1.05, ay + pp["t"] / 2 - 0.1,
                  ay + pp["t"] / 2 + 1.05, ad + 0.3, D_RIM + 1))

    lp = LAP
    lip_ = (rim_prism(lp["i0"], d0=D_RIM - 0.01).cut(rim_prism(lp["i1"], d0=D_RIM - 0.02))
            .intersect(box(-200, 200, -200, 200, D_RIM - 0.01, D_RIM + lp["len"])))
    lip_ = lip_.cut(below(14.3)).cut(lap_flap_zone())
    for sx in (-1, 1):
        lip_ = lip_.cut(pod_corner_cut(sx, 3.69, D_RIM - 1.0, D_RIM + 3.0))
    b = b.union(lip_)
    b = b.cut(below(H_CUT))
    for x, y, dc in heel_screw_lines():

        df = dc - HEEL_BOSS["floor"]
        b = b.cut(cyl(x, y, df, D_RIM + 1.0, HEEL_BOSS["cb"]))

        b = b.cut(box(x - HEEL_BOSS["cb"], x + HEEL_BOSS["cb"], y - 12.0, y, df, D_RIM + 1.0))
        b = b.cut(cyl(x, y, df - 9.5, df + 0.5, PILOT / 2))

    for k in "ABCD":
        x, y = H(f"display_corner_{k}_x"), H(f"display_corner_{k}_y")
        b = b.cut(cyl(x, y, SEAT - 1, SEAT2 + 6.0, SCREEN_HOLE / 2))
        b = b.cut(cyl(x, y, SEAT2, SEAT2 + 4.0, SCREW_HEAD_POCKET / 2))
    return b

# Rear plate, port cover and ventilation openings.
def lid():
    w = POD["wall"]

    p = loz(D_LID, D_RIM, shell_inset(D_RIM) + WN + 0.45, shell_inset(D_RIM) + WN + 0.45)
    for sx in (-1, 1):
        p = p.union(prism_yd(POD["y0"] + w + 0.6, POD["y1"] - w - 0.6, D_LID, D_RIM, 0.0, 0.0,
                             sx * 40.0, sx * (X_EAR - w - 0.6)))

    g = GRILLE
    fig = rbox(g["x0"], g["x1"], g["y0"], g["y1"], D_LID - 1, D_RIM + 1, g["r"])
    slots = union([box(x - 1.2, x + 1.2, g["y0"] - 1, g["y1"] + 1, D_LID - 1, D_RIM + 1)
                   for x in np.arange(g["x0"] + 2.8, g["x1"] - 2.0, 4.0)])
    p = p.cut(slots.intersect(fig))

    ax, ay, _ = hwmod.adapter_socket_centre()

    p = p.cut(rbox(ax - 8.0, ax + 8.0, ay - 5.3, ay + 20.0, D_LID - 1, D_RIM + 1, 1.0))

    p = p.cut(cyl(H("mic_hole_x"), (H("pi_usb3_stack_y_min") + H("pi_usb3_stack_y_max")) / 2, D_LID - 1, D_RIM + 1, 5.6))

    p = p.cut(rbox(51.0, 69.0, FRAME["y0"] + 1.0, FRAME["y1"] - 1.0, D_LID - 1, D_RIM + 1, 3.0))

    x0, x1, y0, y1 = LORA_OPENING
    p = p.cut(rbox(x0, x1, y0, y1, D_LID - 1, D_RIM + 1, 1.0))

    p = p.union(box(44.9, 46.9, POD["y0"] + w, POD["y1"] - w, 34.6, D_LID + 0.01))
    p = p.union(box(44.9, 46.9, -28.0, 24.5, 32.0, 34.7))
    p = p.cut(box(44.8, 47.0, -12.25, 8.75, 31.9, 33.0))

    L, W, T = H("speaker_body_l"), H("speaker_body_w"), H("speaker_body_h")
    top = SPK["d0"] + L
    for y0s in (-10.5, 4.5):
        p = p.union(box(SPK["x_face"] + 6.5, SPK["x_face"] + T - 2.0, SPK["y"] + y0s, SPK["y"] + y0s + 6.0,
                        top + 0.9, D_LID + 0.01))
    for x, y in LID_SCREWS:
        p = p.cut(cyl(x, y, D_LID - 1, D_RIM + 1, CLEAR / 2))

    y_band = yline(H_CUT + 3.5, D_RIM)
    p = p.cut(box(-200, 200, -200, y_band + 0.3, D_LID - 1, D_RIM + 1))

    F = FRAME
    fy0, fy1 = F["y0"] + FLAP_GAP / 2, F["y1"] - FLAP_GAP / 2
    flap = box(X_EAR - w - 0.4, X_EAR, fy0, fy1, BAY_TOP + FLAP_GAP, D_RIM)
    flap = flap.union(box(X_EAR - w - 0.8, X_EAR - 1.0, fy0, fy1, D_LID, D_RIM))
    flap = flap.cut(frame_groove(1, d_lo=BAY_TOP))
    flap = flap.cut(below(H_CUT + 0.3))
    flap = flap.cut(cq.Workplane("XZ").polyline([(X_EAR + 0.01, D_RIM + 0.01), (X_EAR - 0.3, D_RIM + 0.01),
                                                 (X_EAR + 0.01, D_RIM - 0.3)]).close()
                    .extrude(-80.0).translate((0, -40.0, 0)))
    return p.union(flap)

def heel_plan():

    X, F, B, rf, rb = X_EAR, HEEL_FRONT, heel_back(), HEEL_RF, HEEL_RB
    pts = []

    def arc(cx, cy, r, a0, a1, n=16):
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    T = HEEL_TOE_X
    if T >= X - 0.01:
        arc(X - rf, F + rf, rf, -90, 0)
        arc(X - rb, B - rb, rb, 0, 90)
        arc(-X + rb, B - rb, rb, 90, 180)
        arc(-X + rf, F + rf, rf, 180, 270)
        return Polygon(pts)
    fy, fr, fil, rt = HEEL_FLARE["y"], HEEL_FLARE["r"], HEEL_FLARE["fillet"], RING_R
    arc(T - rt, F + rt, rt, -90, 0)
    pts += [(T, fy + 2.0), (-T, fy + 2.0)]
    arc(-T + rt, F + rt, rt, 180, 270)
    toe = Polygon(pts)
    pts = []
    arc(X - fr, fy + fr, fr, -90, 0)
    arc(X - rb, B - rb, rb, 0, 90)
    arc(-X + rb, B - rb, rb, 90, 180)
    arc(-X + fr, fy + fr, fr, 180, 270)
    plan = toe.union(Polygon(pts))
    return plan.buffer(fil, quad_segs=16).buffer(-fil, quad_segs=16)

def chamfer_ring(poly, z0, z1, c, top=True):

    def wire(pg, z, n=256):
        ring = pg.exterior
        if not ring.is_ccw:
            ring = LinearRing(list(ring.coords)[::-1])
        start = ring.project(Point(1000.0, (pg.bounds[1] + pg.bounds[3]) / 2))
        pts = [ring.interpolate((start + ring.length * i / n) % ring.length).coords[0] for i in range(n)]
        return cq.Wire.makePolygon([cq.Vector(x, y, z) for x, y in pts], close=True)
    inner = poly.buffer(-c, quad_segs=16)
    outer = poly
    w_lo, w_hi = (wire(outer, z0), wire(inner, z1)) if top else (wire(inner, z0), wire(outer, z1))
    keep = cq.Workplane("XY").add(cq.Solid.makeLoft([w_lo, w_hi], True))
    return plan_prism(poly.buffer(1.0), z0, z1).cut(keep)

def band_cut(plan, band_plan, z0, z1, zt):

    def wire(pg, z, n=256):
        ring = pg.exterior
        if not ring.is_ccw:
            ring = LinearRing(list(ring.coords)[::-1])
        start = ring.project(Point(1000.0, (pg.bounds[1] + pg.bounds[3]) / 2))
        pts = [ring.interpolate((start + ring.length * i / n) % ring.length).coords[0] for i in range(n)]
        return cq.Wire.makePolygon([cq.Vector(x, y, z) for x, y in pts], close=True)
    keep = plan_prism(band_plan, z0 - 1, z1 + 0.001)
    keep = keep.union(cq.Workplane("XY").add(cq.Solid.makeLoft([wire(band_plan, z1), wire(plan, zt)], True)))
    return plan_prism(plan.buffer(1.0), z0, zt - 0.001).cut(keep)

def plan_prism(poly, z0, z1):

    pts = list(poly.exterior.coords)[:-1]
    return cq.Workplane("XY").workplane(offset=z0).polyline(pts).close().extrude(z1 - z0)

def yz_prism(poly, x0, x1):

    return cq.Workplane("YZ").polyline(poly).close().extrude(x1 - x0).translate((x0, 0, 0))

def sbox_(x0, x1, y0, y1, z0, z1):
    return box(min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1))

def heel_arc():

    yt = B0 + BULGE_T - shell_inset(D_RIM)
    p2 = np.array(D2c(yt, D_TOP))
    return p2 + ARC_R * np.array([-S, -C]), ARC_R

def heel_back():
    centre, r = heel_arc()
    return float(centre[0] + r)

def heel_profile(inset=0.0, n=40):

    centre, r = heel_arc()
    r2 = r - inset
    a_top = math.atan2(C, S)
    pts = [(-80.0, BASE_Z - 5.0), (centre[0] + r2, BASE_Z - 5.0)]
    for i in range(n + 1):
        a = a_top * i / n
        pts.append((centre[0] + r2 * math.cos(a), centre[1] + r2 * math.sin(a)))
    ey, ez = pts[-1]
    pts += [(ey - 150.0 * C, ez + 150.0 * S), (-80.0, ez + 150.0 * S)]
    return pts

# Rear shell, foot, upper screw tabs and power cable exits.
def heel():
    W = WALL
    yb = heel_back()
    plan = heel_plan()
    foot = counter_to_D(plan_prism(plan, BASE_Z, 200.0).intersect(yz_prism(heel_profile(0.0), -100, 100)))

    outside = foot.intersect(box(-200, 200, -200, 200, D_RIM + LAP["gap"], 400).union(below(H_CUT - 0.3)))
    top_half = box(-200, 200, 0, 200, D_RIM - 0.5, 400)
    outside = outside.cut(top_half.cut(rim_prism()))

    inner_plan = plan.buffer(-W, quad_segs=16)
    zb = BASE_Z - 1
    behind_sole = [(SOLE_BACK, H_CUT), (SOLE_BACK, zb), (300.0, zb), (300.0, 300.0),
                   (-100.0, 300.0), (-100.0, H_CUT)]
    plen = (plan_prism(inner_plan, zb, 300.0).intersect(yz_prism(behind_sole, -100, 100))
            .intersect(yz_prism(heel_profile(W), -100, 100)))
    plen = counter_to_D(plen)
    plen = plen.cut(top_half.cut(rim_prism(W)))
    plen = plen.intersect(rim_prism(0.0, d0=D_RIM - 1).union(box(-200, 200, -200, 200, D_RIM + LAP["gap"] + W, 400)))
    h = outside.cut(plen).cut(head_env(0.2))

    d0r = D_RIM + LAP["gap"]

    si_ = shell_inset(D_RIM)
    brk = loz(d0r - 0.01, d0r + 0.3, si_ - 0.05, si_ - 0.05).cut(loz(d0r - 0.01, d0r + 0.3, si_ + 0.31, si_))
    h = h.cut(brk.cut(pods_zone()))
    for sx in (-1, 1):
        xo = sx * X_EAR
        wedge = (cq.Workplane("XZ").polyline([(xo + sx * 0.01, d0r - 0.01), (xo - sx * 0.3, d0r - 0.01),
                                              (xo + sx * 0.01, d0r + 0.3)]).close()
                 .extrude(-(POD["y1"] - POD["y0"] + 2)).translate((0, POD["y0"] - 1, 0)))
        h = h.cut(wedge)
    h = h.cut(pod_edges(D_RIM - 1, 300, top_only=True))

    band_plan = plan.buffer(-BAND["in"], quad_segs=16)
    h = h.cut(counter_to_D(chamfer_ring(band_plan, 7.0, H_CUT + 0.01, 1.0, top=True))
              .intersect(box(-200, 200, -200, 200, -50, D_RIM + LAP["gap"])))
    h = h.cut(counter_to_D(chamfer_ring(band_plan, BASE_Z - 0.01, BASE_Z + 0.5, 0.5, top=False)))
    zt = BAND["z"] + BAND["in"] / math.tan(math.radians(40.0))
    h = h.cut(counter_to_D(band_cut(plan, band_plan, BASE_Z - 1, BAND["z"], zt)))

    inner_band = inner_plan.buffer(-BAND["in"], quad_segs=16)
    ring_ = plan_prism(inner_plan, BASE_Z, zt).cut(plan_prism(inner_band, BASE_Z - 1, zt + 1))
    h = h.union(counter_to_D(ring_).intersect(outside).cut(head_env(0.2)))


    adds = [sbox_(sx * 57.8, sx * (X_EAR - W + 0.01), yb - W - 16.5, yb - W + 0.01, BASE_Z, BASE_Z + 4.0)
            for sx in (-1, 1)]
    c = CLIP
    adds.append(sbox_(-X_EAR + W - 0.01, c["x1"], c["yc"] - 5.0, yb - W + 0.01, BASE_Z, 16.5))
    h = h.union(counter_to_D(union(adds)).intersect(foot).cut(head_env(0.2)))

    d_end = D_RIM + LAP["len"] + LAP["end"]

    reb = (rim_prism(LAP["skin"], d0=d0r - 0.01).cut(rim_prism(LAP["i1"] + 0.4, d0=d0r - 0.02))
           .intersect(box(-200, 200, -200, 200, d0r - 0.01, d_end)))
    reb = reb.cut(below(13.8)).cut(lap_flap_zone(-0.45))
    for sx in (-1, 1):
        reb = reb.cut(pod_corner_cut(sx, 2.91, d0r - 1.0, d_end + 1.0))
    h = h.cut(reb)
    flap_lip = (box(X_EAR - LAP["i1"], X_EAR - LAP["i0"], -200, 200, D_RIM + 0.3, d0r + 0.01)
                .intersect(lap_flap_zone(-0.45)).cut(below(14.3)))
    h = h.union(flap_lip)

    foot_lip = (rim_prism(1.9, d0=D_RIM).cut(rim_prism(2.75, d0=D_RIM - 0.01))
                .intersect(box(-200, 200, -200, 200, D_RIM + 0.3, d0r + 0.01))
                .intersect(below(13.9)).cut(below(H_CUT - 0.3)))
    h = h.union(foot_lip)

    h = h.cut(counter_to_D(box(-BACK_GAP["x"], BACK_GAP["x"], yb - W - BAND["in"] - 1, yb + 1, BASE_Z - 1,
                                BACK_GAP["z1"])))

    g = BACK_GRILLE
    field = box(g["x0"], g["x1"], yb - W - 1, yb + 1, g["z0"], g["z1"]).edges("|Y").fillet(g["r"])
    n = int((g["x1"] - g["x0"] - g["slot"]) // g["pitch"]) + 1
    x_first = (g["x0"] + g["x1"]) / 2 - (n - 1) * g["pitch"] / 2

    slots = (cq.Workplane("XZ", origin=(0, yb + 1, 0))
             .pushPoints([(x_first + i * g["pitch"], (g["z0"] + g["z1"]) / 2) for i in range(n)])
             .slot2D(g["z1"] - g["z0"], g["slot"], 90).extrude(W + 2))
    h = h.cut(counter_to_D(slots))

    xa, xb = -X_EAR + W + BAND["in"] - 0.1, c["x1"] + 0.01
    yc, zc, r, r2 = c["yc"], c["zc"], c["r"], c["r2"]
    z2 = zc + r + 0.6 + r2
    a = math.radians(40.0)
    chan = cq.Workplane("YZ").center(yc, zc).circle(r).extrude(xb - xa).translate((xa, 0, 0))
    chan2 = cq.Workplane("YZ").center(yc, z2).circle(r2).extrude(xb - xa).translate((xa, 0, 0))

    tw, tw2 = c["throat"] + 0.6, c["throat2"] + 0.6
    throat = box(xa, xb, yc - tw / 2, yc + tw / 2, BASE_Z - 1, zc)
    throat2 = box(xa, xb, yc - tw2 / 2, yc + tw2 / 2, zc, z2)
    tip = yz_prism([(yc - r2 * math.cos(a), z2 + r2 * math.sin(a)), (yc, z2),
                    (yc + r2 * math.cos(a), z2 + r2 * math.sin(a)), (yc, z2 + r2 / math.sin(a))], xa, xb)
    h = h.cut(counter_to_D(chan.union(chan2).union(throat).union(throat2).union(tip)))

    z_r1 = zc - math.sqrt(r * r - (tw / 2) ** 2) - 0.6
    z_r2 = zc + r + 0.3
    ribs = union([cq.Workplane("YZ").center(yc + sg_ * w_ / 2, z_).circle(0.3).extrude(xb - xa - 0.2)
                  .translate((xa + 0.1, 0, 0)) for sg_ in (-1, 1) for w_, z_ in ((tw, z_r1), (tw2, z_r2))])
    h = h.union(counter_to_D(ribs))

    xw0, xw1 = -X_EAR - 1.0, xa + 0.2
    rr = r + 0.1
    notch = yz_prism([(yc - rr, BASE_Z - 1), (yc + rr, BASE_Z - 1), (yc + rr, z2),
                      (yc, z2 + rr / math.tan(math.radians(40.0))), (yc - rr, z2)], xw0, xw1)
    h = h.cut(counter_to_D(notch))

    hb = HEEL_BOSS
    for x, y, dc in heel_screw_lines():
        df, dh = dc - hb["floor"], dc + hb["head"]
        h = h.union(cyl(x, y, df, dh, hb["r"]))
        h = h.cut(teardrop_d(x, y, df - 1.0, dh + 0.1, 1.9, cap=2.4))

        h = h.cut(box(x - HEAD / 2 - 0.2, x + HEAD / 2 + 0.2, y - 12.0, y + 7.5, dh, dh + 30.0))

    for sx in (-1, 1):
        xo = sx * X_EAR
        tri = [(xo - sx * 1.0, -2.0), (xo + sx * 0.5, -0.8), (xo + sx * 0.5, -3.8)]
        h = h.cut(cq.Workplane("XY").workplane(offset=D_RIM + LAP["len"] + LAP["end"] + 0.01)
                  .polyline(tri).close().extrude(300.0))

    h = h.cut(counter_to_D(union([cyl(fx, fy, BASE_Z - 1.0, BASE_Z + 1.0, SEAT_R) for fx, fy in feet_counter()])))

    F = FRAME
    for sx in (-1, 1):
        xo = sx * X_EAR
        xa, xb = sorted((xo - sx * 0.5, xo + sx * 1.0))
        for y in (F["y0"], F["y1"]):
            h = h.cut(box(xa, xb, y - 0.2, y + 0.2, D_RIM - 1.0, 300.0))

    t = HEEL_TABS
    env = rim_prism(0.3, d0=D_RIM - 1)
    for x, y in LID_SCREWS:
        sx = 1 if x > 0 else -1
        foot = cyl(x, y, D_RIM + t["gap"], t["arm_d0"] + 0.01, t["foot_r"])
        boss = cyl(x, y, t["arm_d0"], t["d1"], t["r"])
        arm = box(min(x, sx * 95.0), max(x, sx * 95.0), y - t["r"], 95.0, t["arm_d0"], t["d1"]).intersect(env)
        tab = foot.union(boss).union(arm)
        # Sloped braces carry both top tabs back to the side walls.
        x_in, y_bot, m = x - sx * t["r"], y - t["r"], 0.75

        def corbel(xa, xb_, d0_, d1_):
            pts = [(xa, y_bot - m * (abs(xa) - abs(x_in))), (xa, y), (xb_, y), (xb_, y_bot - m * (abs(xb_) - abs(x_in)))]
            return (cq.Workplane("XY").polyline(pts).close().extrude(d1_ - d0_).translate((0, 0, d0_))
                    .intersect(env))

        tab = tab.union(corbel(x_in, sx * 95.0, t["arm_d0"], t["d1"]))
        tab = tab.union(corbel(x - sx * t["foot_r"], x + sx * t["foot_r"], D_RIM + t["gap"], t["arm_d0"] + 0.01))
        tab = tab.cut(teardrop_d(x, y, D_RIM - 1.0, t["d1"] + 1.0, CLEAR / 2, cap=2.4))
        seat = D_RIM + t["gap"] + t["floor"]
        tab = tab.cut(teardrop_d(x, y, seat, t["d1"] + 20.0, HEAD / 2, cap=HEAD / 2 + 0.6))
        h = h.union(tab)
    return h

SEAT_R = 6.55

def feet_counter():
    yb = heel_back()

    e = BAND["in"] + 0.5 + 0.8 + SEAT_R

    dy = -2.0 - (HEEL_FRONT + RING_R)
    xf = min(58.0, HEEL_TOE_X - RING_R + math.sqrt(max((RING_R - e) ** 2 - dy * dy, 0.0)))
    return [(-xf, -2.0), (xf, -2.0), (-(X_EAR - e), yb - e), (X_EAR - e, yb - e)]

# Return the assembly shape and the rigid transform for printing each part.
def parts():
    r, b, l, h = ring(), body(), lid(), heel()
    g1 = r.intersect(rbox(-POCKET_W / 2 - 4.0, POCKET_W / 2 + 4.0, -POCKET_H / 2 - 4.0, POCKET_H / 2 + 4.0,
                          -FRONT_Z, SEAT + 0.01, POCKET_R + 4.0))
    for x, yh, sg in RING_SCREWS:
        p_, u_ = screw_axis(x, yh, sg)
        g1 = g1.cut(cyl_axis(tuple(p_ - u_ * 5.0), tuple(p_ + u_ * 20.0), PILOT / 2 + 1.0))

    g2 = b.intersect(box(-90.0, 90.0, -70.0, 70.0, SEAT - 1, SEAT2 + 1.0))
    coupon = box(0, 46, 0, 12, 0, 10)
    for i, dia in enumerate((2.7, 2.8, 2.9)):
        coupon = coupon.cut(cyl(6 + 9 * i, 6, -1.0, 11, dia / 2))
        for j in range(i + 1):
            coupon = coupon.cut(box(6 + 9 * i - 2.4 + 1.6 * j, 6 + 9 * i - 1.6 + 1.6 * j, -1, 1.0, 9.2, 11))

    coupon = coupon.cut(cyl(30.0, 6.0, -1, 11, CLEAR / 2)).cut(cyl(30.0, 6.0, 6.6, 11, RING_HEAD / 2))

    coupon = coupon.cut(cyl(41.0, 1.5 + PILOT / 2, -1.0, 11, PILOT / 2))

    port_face_up = np.array([[0, 0, -1, 0], [0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float)
    face_up = np.eye(4)
    seat_down = np.diag([1., -1., -1., 1.])
    return [
        ("01-visor-ring", r.mirror("XY"), face_up),
        ("02-body", b.mirror("XY"), seat_down),
        ("03-lid", l.mirror("XY"), face_up),
        ("04-heel", h.mirror("XY"), D2C),
        ("05-bay-cover", bay_cover().mirror("XY"), port_face_up),
        ("g1-gauge-ring", g1.mirror("XY"), face_up),
        ("g2-gauge-seat", g2.mirror("XY"), seat_down),
        ("g3-gauge-screw", coupon, face_up),
    ]
