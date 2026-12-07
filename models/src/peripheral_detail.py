"""Offline render meshes for the hardware fitted behind Astro's glass.

Coordinates match the current CAD export in millimetres. Everything here is
render-only. See THIRD-PARTY.md for references and third-party licenses.
"""
import math
import gzip
from pathlib import Path
import re

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt

# Move the speaker illustration from the hardware module's nominal seat to
# the released v2 pocket in case.SPK. The CAD bumper already uses that seat.
SPEAKER_REGISTRATION = Vector((0.5, 2.0, 0.85))
TAU = math.tau
JST = Path(__file__).with_name("vendor") / "kicad" / "JST_XH_B2B-XH-A_1x02_P2.50mm_Vertical.wrl.gz"

# Linear values, studio-lit for the same AgX view transform as the case.
FINISH = {
    "screen solder mask": ((.004,.027,.145),.51,.045), "screen traces": ((.008,.068,.245),.34,.12),
    "ceramic tin": ((.63,.66,.67),.31,.62), "ceramic": ((.29,.16,.070),.54,.03),
    "silkscreen": ((.71,.76,.72),.60,0),
    "cyan pcb": ((.015,.095,.35),.39,.12), "black pcb": ((.022,.029,.032),.36,.14),
    "routing": ((.048,.067,.065),.34,.24), "blue routing": ((.018,.16,.37),.35,.15),
    "substrate": ((.22,.16,.080),.55,.08), "gold": ((.8,.47,.12),.28,.78),
    "nickel": ((.58,.61,.65),.30,.83), "matte steel": ((.33,.36,.38),.41,.70),
    "ivory": ((.82,.83,.76),.36,.01), "abs": ((.027,.031,.034),.33,.02),
    "rubber": ((.020,.023,.026),.65,0), "ink": ((.86,.90,.87),.5,.01),
    "jet": ((.006,.010,.014),.42,0), "kapton": ((.48,.16,.024),.31,.31),
    "mask": ((.031,.037,.045),.41,.02), "cone": ((.50,.53,.54),.37,.65),
    "brown": ((.29,.14,.060),.53,.12), "red": ((.48,.022,.014),.42,.02),
}
MATERIALS = {}


def mat(k):
    if k not in MATERIALS:
        c, r, m = FINISH[k]
        v = bpy.data.materials.new("Component · " + k)
        v.diffuse_color = (*c, 1)
        v.use_nodes = True
        s = v.node_tree.nodes.get("Principled BSDF")
        s.inputs["Base Color"].default_value = (*c,1)
        s.inputs["Roughness"].default_value = r
        s.inputs["Metallic"].default_value = m
        MATERIALS[k] = v
    return MATERIALS[k]


def arc(x,y,r,n=32):
    return [(x+r*math.cos(a*TAU/n),y+r*math.sin(a*TAU/n)) for a in range(n)]


def rect(x0,x1,y0,y1,r=0):
    if not r:
        return [(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
    r = min(r,(x1-x0)/2,(y1-y0)/2)
    out = []
    for cx,cy,angle in [(x1-r,y0+r,-90),(x1-r,y1-r,0),(x0+r,y1-r,90),(x0+r,y0+r,180)]:
        for k in range(7):
            a=math.radians(angle+k*15)
            p=(cx+r*math.cos(a),cy+r*math.sin(a))
            if not out or math.dist(out[-1],p) > 1e-5: out.append(p)
    return out[:-1] if math.dist(out[0],out[-1]) < 1e-5 else out


def inside(p,loop):
    x,y=p
    return bool(sum((a[1]>y)!=(b[1]>y) and x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0] for a,b in zip(loop,loop[1:]+loop[:1]))%2)


class Mesh:
    def __init__(self): self.v=[];self.faces=[];self.m=[];self.smooth=[]

    def section(self,points,faces,m,smooth=False):
        k=len(self.v); self.v.extend(points)
        for f in faces:
            self.faces.append(tuple(i+k for i in f));self.m.append(m);self.smooth.append(smooth)

    def slab(self,outline,z0,z1,m,holes=(),axis="z",edge=None):
        # A constrained triangulation leaves the connector key, screw holes
        # and mic apertures as real openings on both faces.
        loops=[outline,*holes]
        xy=sum(loops,[]); spans=[];k=0
        for loop in loops:
            spans.extend((k+i,k+(i+1)%len(loop)) for i in range(len(loop))); k+=len(loop)
        def to3(p,z): return (*p,z) if axis=="z" else (z,p[0],p[1])
        v,_,tri,*_=delaunay_2d_cdt([Vector(p) for p in xy],spans,[],0,1e-6)
        faces=[]
        for f in tri:
            cx=sum(v[i].x for i in f)/len(f);cy=sum(v[i].y for i in f)/len(f)
            if inside((cx,cy),outline) and not any(inside((cx,cy),h) for h in holes):
                faces.append(tuple(f))
        for z,rev in ((z0,True),(z1,False)):
            self.section([to3(p,z) for p in v],[tuple(reversed(f)) if rev else f for f in faces],m)
        for loop in loops:
            a=[to3(p,z0) for p in loop];b=[to3(p,z1) for p in loop];n=len(a)
            self.section(a+b,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],edge or m)

    def box(self,x0,x1,y0,y1,z0,z1,m):
        p=rect(x0,x1,y0,y1);a=[(*v,z0) for v in p]+[(*v,z1) for v in p]
        self.section(a,[(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)],m)

    def ribbon(self,centres,width,m):
        # Extruded surface with a narrow edge through the thickness.
        d=Vector((0,width/2,0));a=[Vector(p)-d for p in centres];b=[p+2*d for p in a]
        n=len(a);self.section(a+b,[(i,i+1,n+i+1,n+i) for i in range(n-1)],m)

    def tube(self,path,r,m,n=8):
        v=[];f=[]
        for i,p in enumerate(path):
            t=(Vector(path[min(i+1,len(path)-1)])-Vector(path[max(0,i-1)])).normalized()
            a=t.cross(Vector((0,0,1)))
            if a.length < .001: a=t.cross(Vector((0,1,0)))
            a.normalize();b=t.cross(a).normalized()
            v.extend(Vector(p)+r*(a*math.cos(k*TAU/n)+b*math.sin(k*TAU/n)) for k in range(n))
            if i: f.extend(((i-1)*n+k,(i-1)*n+(k+1)%n,i*n+(k+1)%n,i*n+k) for k in range(n))
        self.section(v,f,m,True)

    def label(self,txt,x,y,z,size,m,reverse=False):
        # Blender's bundled typeface; convert to polygons once before animation.
        curve=bpy.data.curves.new("component marking","FONT")
        curve.body=txt;curve.size=size;curve.resolution_u=4
        obj=bpy.data.objects.new("component marking",curve);bpy.context.scene.collection.objects.link(obj)
        try:
            ev=obj.evaluated_get(bpy.context.evaluated_depsgraph_get());g=ev.to_mesh()
            xy=[(x+p.co.x,y+(-1 if reverse else 1)*p.co.y,z) for p in g.vertices]
            self.section(xy,[tuple(reversed(p.vertices[:])) if reverse else p.vertices[:] for p in g.polygons],m)
            ev.to_mesh_clear()
        finally:
            bpy.data.objects.remove(obj,do_unlink=True);bpy.data.curves.remove(curve)

    def set(self,obj):
        out=bpy.data.meshes.new(obj.name+" · detailed")
        out.from_pydata(self.v,[],self.faces);out.update()
        keys=list(dict.fromkeys(self.m))
        for key in keys: out.materials.append(mat(key))
        out.polygons.foreach_set("material_index",[keys.index(k) for k in self.m])
        out.polygons.foreach_set("use_smooth",self.smooth)
        old=obj.data;obj.data=out
        if not old.users: bpy.data.meshes.remove(old)


def electronics(objects):
    x=Mesh()
    # Published Geekworm outline and hole positions. The four SSD mounts
    # belong to the storage form factors, separate from the three Pi mounts.
    outline=[(-43.25,4.75),(-38.25,4.75),(-38.25,-10.25),(-43.25,-10.25),(-43.25,-25.25),
             (-42.9,-26.9),(-41.4,-28.3),(-39.75,-28.75),(-38,-28.3),(-36.5,-26.8),
             (-36.25,-25.25),(-36.25,-21.45),(-15.75,-21.45),(-14.75,-20.45),(-14.75,-3.25),
             (42.8,-3.25),(43.95,-2.1),(43.95,19.6),(42.8,20.75),(21.75,20.75),(21.75,23.75)]
    for cx in [18.25,-39.75]:
        if cx < 0: outline += [(14.75,20.75),(-36.25,20.75),(-36.25,23.75)]
        outline += [(cx+3.5*math.cos(i*math.pi/12),23.75+3.5*math.sin(i*math.pi/12)) for i in range(1,13)]
    pi=[(-39.75,23.75),(18.25,23.75),(-39.75,-25.25)]
    mounts=[(-40.15+s,8.75) for s in (0,20,38,50)]
    holes=[arc(a,b,1.38,18) for a,b in pi]+[arc(a,b,1.10,18) for a,b in mounts]
    x.slab(outline,-32.69,-31.09,"black pcb",holes,edge="substrate")
    for zz in (-32.71,-31.07):
        for a,b in pi+mounts:
            r=1.38 if (a,b) in pi else 1.1
            x.slab(arc(a,b,2.65,24),zz-.012,zz+.012,"gold",[arc(a,b,r,18)])
        # Solder mask relief; paths flow from PCIe connection to the M.2 socket.
        for j in range(8):
            path=[(-36+j*.35,-3.4,zz),(-29+j*.35,-3.4,zz),(-24+j*.35,1.0+j*.42,zz),
                  (6+j*.4,1+j*.42,zz),(14+j*.38,8+j*.36,zz),(36,8+j*.36,zz)]
            x.tube(path,.086,"routing",4)
    x.slab(rect(-33.4,-28,-21,-15.9,.65),-35.78,-32.69,"matte steel")
    # The 2280 spacer rises from the HAT to the solder face of the drive.
    # Its M2 screw and the half-round drive notch share the same axis.
    mount_x, mount_y = mounts[0]
    bore = arc(mount_x, mount_y, 1.03, 24)
    x.slab(arc(mount_x, mount_y, 2.74, 6), -36.11, -32.69, "gold", [bore])
    screw = Mesh()
    screw.slab(arc(mount_x, mount_y, .96, 28), -37.52, -33.20, "nickel")
    screw.slab(arc(mount_x, mount_y, 2.73), -37.40, -36.94, "nickel")
    cross = [(mount_x + a, mount_y + b) for a,b in (
        (-.22,1.36),(.22,1.36),(.22,.22),(1.36,.22),(1.36,-.22),(.22,-.22),
        (.22,-1.36),(-.22,-1.36),(-.22,-.22),(-1.36,-.22),(-1.36,.22),(-.22,.22))]
    screw.slab(arc(mount_x, mount_y, 2.47), -38.30, -37.40, "nickel", [cross])
    retainer = bpy.data.objects.new("ssd-retainer",bpy.data.meshes.new("ssd-retainer"))
    bpy.context.scene.collection.objects.link(retainer)
    screw.set(retainer)
    objects["ssd-retainer"] = retainer
    x.box(-37.8,-34.4,-9.5,3.5,-34.18,-32.69,"ivory")
    x.box(-37.7,-36.9,-9.6,3.6,-34.55,-34.16,"abs")
    for j in range(9):
        px=-32+j*1.68
        x.box(px,px+.9,-9.8,-8.6,-33.21,-32.68,"brown")
        x.box(px-.17,px+.08,-9.8,-8.6,-33.24,-32.68,"nickel")
    x.label("X1001", -32,-13,-32.73,2.6,"ink",True)
    x.label("PCIe  /  M.2", -16,13,-31.064,2,"ink")
    x.set(objects["x1001-board"])

    # KiCad's exact B2B-XH-A 2-position connector, unmodified upstream WRL.
    # VRML coordinates are in tenths of an inch. Board placement is in mm.
    h=Mesh()
    for indices,coords,material in re.findall(r'coordIndex\s*\[([^\]]+)\].*?point\s*\[([^\]]+)\].*?material USE ([\w-]+)',gzip.decompress(JST.read_bytes()).decode("ascii"),re.S):
        v=[tuple(map(float,q.split())) for q in coords.strip().split(',')]
        pts=[(-20.55+2.54*(a-.492),-15.81-2.54*(b+.205),-32.69-2.54*c) for a,b,c in v]
        f=[];curr=[]
        for i in map(int,indices.replace(" ","").split(',')):
            if i==-1: f.append(tuple(curr));curr=[]
            else: curr.append(i)
        h.section(pts,f,"ivory" if "PLASTIC" in material else "nickel")
    assert len(h.faces)>200
    h.set(objects["x1001-5v-socket"])

    socket=Mesh()
    # The card inserts toward +X. Its 0.83 mm PCB sits between the two
    # jaws; the short M-key rib enters only the notch in the contact edge.
    socket.box(33.75,43.35,-2.75,20.25,-36.01,-32.69,"abs")
    socket.box(34.30,43.35,-2.75,20.25,-38.10,-37.05,"abs")
    socket.box(40.05,43.35,-2.75,20.25,-37.05,-36.01,"jet")
    socket.box(35.95,40.05,1.29,2.19,-37.05,-36.01,"abs")
    for low, high in ((-2.75,-2.35),(19.85,20.25)):
        socket.box(34.30,40.05,low,high,-37.05,-36.01,"abs")
        socket.box(35.00,40.00,low,high,-38.40,-38.10,"nickel")
    for j in range(41):
        y = -1.66 + j*.5
        if 1.0 < y < 2.5: continue
        socket.box(36.95,39.78,y,y+.30,-36.094,-36.01,"gold")
        socket.box(36.95,39.78,y,y+.30,-37.05,-36.969,"gold")
    socket.set(objects["m2-socket"])

    # A standard single-sided M-key 2280 module with a half-round retaining
    # cutout at its far end, actual edge fingers, packages and two data labels.
    s=Mesh()
    outline=[(-40.15,-1.65),(-39.55,-2.25),(37,-2.25),(37,-1.82),(39.85,-1.82),
             (39.85,1.18),(35.65,1.18),(35.65,2.30),(39.85,2.30),(39.85,19.31),(37,19.31),
             (37,19.75),(-39.55,19.75),(-40.15,19.15),(-40.15,11.05)]
    outline += [(-40.15+2.30*math.cos(math.pi/2-j*math.pi/18),8.75+2.30*math.sin(math.pi/2-j*math.pi/18)) for j in range(1,19)]
    s.slab(outline,-36.94,-36.11,"black pcb",edge="substrate")
    for z in (-36.10,-36.96):
        for j in range(41):
            yy=-1.66+j*.5
            if 1.0 < yy < 2.5: continue
            s.box(36.95,39.85,yy,yy+.34,z-.012,z+.012,"gold")
    for x0,x1,y0,y1 in [(-29,-14,-.2,16.8),(-12,2,-.2,16.8),(11.5,24.8,2.4,15.1)]:
        s.slab(rect(x0,x1,y0,y1,.43),-38.25,-36.94,"rubber")
    s.slab(rect(-34.6,31.4,-.66,18.16,.65),-38.40,-38.26,"mask")
    s.label("P310",3.5,14.7,-38.427,5,"ink",True)
    s.label("PCIe Gen4   NVMe",-31.5,12.8,-38.427,2.45,"ink",True)
    s.slab(rect(-35.1,32.1,-.70,18.26,.45),-36.115,-36.062,"mask")
    s.label("1TB   PCIe Gen4 NVMe",-32,11.8,-36.040,2.81,"ink")
    s.label("M.2 2280       P310",-32,6.8,-36.040,2.17,"ink")
    for j,w in enumerate((.24,.42,.15,.27,.50,.25,.47,.18,.38,.62,.27,.18,.45,.60)):
        yy=1.3+j*.83;s.box(19,29.9,yy,yy+w,-36.06,-36.039,"ink")
    s.set(objects["ssd"])

    flex=Mesh()
    p=[]
    for j in range(30):
        t=j/29
        p.append((-38.37-7.05*math.sin(math.pi*t),-2.88,-15.0-19.57*t))
    flex.ribbon(p,13.5,"kapton")
    for j in range(13): flex.ribbon([(a-.04,b-5.9+j*.96,c) for a,b,c in p],.21,"gold")
    flex.set(objects["pcie-ribbon"])


def display(objects):
    # Product photograph observed from the rear, in landscape. Four measured
    # bosses register the orthographic reference to Astro's CAD frame. The
    # outlines and all bonded substrate dimensions use the STEP/DXF envelope.
    def xy(u,v): return ((502.5-u)/5.77,(386.8-v)/5.77)
    def pack_box(mesh,u,v,w,h,z0,z1,finish,radius=0):
        x,y=xy(u,v); x1,y1=xy(u+w,v+h)
        mesh.slab(rect(x1,x,y1,y,radius),z0,z1,finish)
    def desc(m,txt,u,v,sz):
        x,y=xy(u,v); start=len(m.v)
        m.label(txt,0,0,-4.746,sz,"ink")
        for i in range(start,len(m.v)):
            a,b,c=m.v[i];m.v[i]=(x-a,y+b,c)
        # Reverse face orientation to look out of the back of the panel.
        # Cycles renders both faces; the reflection above points it rearward.
    def outline_print(m,x0,x1,y0,y1,stroke=.072):
        p=rect(x0,x1,y0,y1)
        m.tube([(x,y,-4.742) for x,y in p+p[:1]],stroke,"silkscreen",4)
    def smd(m,u,v,w,h):
        x,y=xy(u,v);x1,y1=xy(u+w,v+h)
        cap=max(w,h)/5.77*.26
        outline_print(m,x1-.16,x+.16,y1-.16,y+.16,.056)
        m.slab(rect(x1,x,y1,y,.082),-5.20,-4.70,"ceramic")
        if w>h:
            for xx in (x1,x-cap):
                m.slab(rect(xx,xx+cap,y1-.045,y+.045,.065),-5.255,-4.72,"ceramic tin")
        else:
            for yy in (y1,y-cap):
                m.slab(rect(x1-.045,x+.045,yy,yy+cap,.065),-5.255,-4.72,"ceramic tin")
    corner=[(-62,-30.65),(-61.83,16.75),(48.21,31.71),(60.08,-31)]
    inner=[(-39.75,-25.25),(-39.75,23.75),(18.25,23.75),(18.25,-25.25)]
    d=Mesh()
    # Recesses at the HDMI/power edge and the TOUCH edge expose the silver
    # LCD back. The former green/blue rectangular fit volume obscured both.
    outline=[(-66.05,-34.55),(-65.52,-35.10),(63.70,-35.10),(64.25,-34.55),
             (64.25,-26.37),(45.70,-26.37),(45.70,-12.33),(64.25,-12.33),
             (64.25,34.7),(63.65,35.30),(22.99,35.30),(22.99,27.43),(-45.57,27.43),
             (-45.57,35.30),(-65.45,35.30),(-66.05,34.70)]
    holes=[arc(a,b,1.10,24) for a,b in corner+inner]
    d.slab(outline,-4.70,-3.70,"screen solder mask",holes,edge="substrate")
    for x,y in corner+inner:
        d.slab(arc(x,y,2.99),-4.732,-4.702,"nickel",[arc(x,y,1.1)])
    # Original traces beneath solder mask. Route the bundles along the observed
    # IC / flex and connector lanes instead of patterning the board at random.
    for u,v,steps,count in [
        (260,338,[(183,338),(174,329),(174,300)],5),
        (564,414,[(544,414),(515,385),(439,385)],7),
        (565,450,[(537,477),(485,477),(462,454)],7),
        (605,421,[(646,421),(666,401),(666,355),(616,305)],5),
        (583,453,[(610,480),(610,500),(580,530),(403,530)],4),
        (790,480,[(772,480),(750,502),(750,534)],5),
        (328,312,[(317,322),(284,322)],4),
    ]:
        for j in range(count):
            shift=j*1.7
            points=[(*xy(a+shift,b+shift),-4.715) for a,b in [(u,v),*steps]]
            d.tube(points,.106,"screen traces",5)
    # Physical locations of the major packages and bypass components read from
    # the board photo, registered against the four external posts.
    for (u,v,w,h,legs) in [(236,253,55,26,8),(334,292,28,29,4),(255,342,34,39,9),
                             (559,408,47,49,13),(788,450,37,42,11),(480,553,18,20,5),
                             (720,471,25,33,0),(717,326,32,32,0),(343,360,17,19,0)]:
        x0,y0=xy(u,v);x1,y1=xy(u+w,v+h)
        outline_print(d,x1-.54,x0+.54,y1-.54,y0+.54,.077)
        pack_box(d,u,v,w,h,-6.23 if legs else -6.65,-4.70,"abs" if legs else "matte steel",.28)
        if legs:
            for j in range(legs):
                for sign in (-1,1):
                    px=u+2+(w-4)*j/max(1,legs-1);py=v-2.0 if sign<0 else v+h
                    pack_box(d,px,py,1.10,2.0,-5.08,-4.70,"nickel")
            if legs>=9:
                for j in range(legs):
                    for px in (u-2.0,u+w):
                        pack_box(d,px,v+2+(h-4)*j/(legs-1),2.0,1.1,-5.08,-4.70,"nickel")
        x,y=xy(u+3,v+3)
        d.slab(arc(x,y,.23,10),-6.24,-6.23,"matte steel")
    for u,v,n,dx,dy,w,h in [(234,223,8,9.6,0,6.3,12),(231,302,9,9.7,0,6.6,12),(298,338,7,0,9.8,11,6.1),
                              (522,371,6,0,9.8,12,6.1),(638,370,7,0,10,11,6.1),(570,518,7,9.2,0,6,11),
                              (681,303,5,10.2,0,6.3,11),(684,380,7,10.1,0,6.1,12),(770,420,6,9,0,6,9.5),
                              (821,207,4,0,11.4,10,6.1),(345,370,4,0,9.2,10.2,5.8),(458,541,4,0,9.6,10,5.8),
                              (833,446,6,0,8.3,9.0,5.3),(307,260,2,12,0,6.4,10),(493,540,2,12,0,6.2,11)]:
        for j in range(n): smd(d,u+j*dx,v+j*dy,w,h)
    for u,v,n,dx,dy,w,h in [
        (278,384,5,0,9.7,11,5.8),(307,369,4,0,9.7,9,5.9),(770,270,2,0,9.2,10.4,6.1),
        (810,283,4,9.6,0,6.4,10.5),(776,320,7,10.2,0,6.5,11.5),(796,342,4,0,8.0,10.5,5.7),
        (770,386,6,9.6,0,6.6,10.4),(836,505,4,0,8.1,9,5.6),(776,508,3,9.7,0,6.8,11.3),
        (773,552,3,0,8.4,9.4,5.5),(799,551,5,8.9,0,5.7,10.3),(832,230,3,0,8.3,9.2,5.5),
        (311,263,2,11,0,6,10),(529,442,4,0,10.1,10.5,6.5),(258,446,3,10.4,0,6.6,10.2),
        (689,425,5,9.5,0,6.5,9.6),(738,480,4,0,8.6,9.8,5.8),(645,485,3,0,9,9,6),
        (463,561,3,0,7,8.8,4.4),(500,562,2,0,8,8.5,4.8),(306,342,3,10,0,6.0,8.5)]:
        for j in range(n): smd(d,u+j*dx,v+j*dy,w,h)
    for u,v in [(339,231),(339,248),(680,440),(705,440),(782,191),(802,191),(820,191)]:
        smd(d,u,v,10.2,14)
    desc(d,"5.5inch 1440x2560 LCD",379,326,3.10)
    desc(d,"USB Capacitive Touch Screen",380,348,1.92)
    desc(d,"Touch Rotate",153,410,1.42);desc(d,"ON/OFF",175,444,1.58)
    desc(d,"Power",673,276,1.70)
    d.set(objects["display-pcb"])

    # Outside the two PCB cutouts the module's rear is a thin steel LCD can.
    lcd=objects["display-lcd"];lcd.data.materials.clear();lcd.data.materials.append(mat("matte steel"))
    bosses=Mesh()
    for x,y in inner+corner:
        bosses.slab(arc(x,y,2.75,36),-8.75,-4.72,"nickel",[arc(x,y,1.025,24)])
        bosses.slab(arc(x,y,1.27,28),-8.748,-8.48,"gold",[arc(x,y,1.025,24)])
    bosses.set(objects["display-corner-standoffs"])
    # The four spacers under the Pi start at the ends of those display posts.
    # The fit model lumped both into one cylinder that left with the Pi.
    posts=Mesh()
    for x,y in inner:
        posts.slab(arc(x,y,2.68,6),-12.75,-8.75,"gold",[arc(x,y,1.025,20)])
    posts.set(objects["standoffs"])

    p=Mesh()
    # A receptacle is an open-ended metal shell. Board edges and male plug tips
    # remain independently inspectable. Local coordinates match both bridges.
    def receptacle(usb_edge,x,depth,w,h,mouth,base,kind):
        s=Mesh();profile="A" if kind=="HDMI A" else "micro"
        _pipe(s,x,depth,w,h,base,mouth,"nickel",profile,.28 if kind=="HDMI A" else .20)
        # Shield spring fingers are stamped into the broad rear-facing sheet.
        # Model the relief and raised silver tongue, visible from above.
        face=depth+h/2+.028
        for sign in (-1,1):
            x0=x+sign*w*.30
            sw=1.32 if kind=="HDMI A" else .72
            sh=5.15 if kind=="HDMI A" else 2.32
            s.box(x0-sw*.53,x0+sw*.53,face-.022,face+.008,mouth-sh-1.1,mouth-1.07,"jet")
            s.box(x0-sw*.38,x0+sw*.38,face+.01,face+.085,mouth-sh-.97,mouth-1.87,"nickel")
        s.box(x-w*.38,x+w*.38,face-.014,face+.007,base+.80,base+.90,"matte steel")
        # The HDMI blade sits inside the central gap of the male ring.
        ht=.50 if kind=="HDMI A" else .44
        blade=depth if kind=="HDMI A" else depth-.07
        s.box(x-w*.405,x+w*.405,blade-ht/2,blade+ht/2,base+.6,mouth-.65,"jet")
        count=19 if kind=="HDMI A" else 5
        for j in range(count):
            xx=x+(j-(count-1)/2)*(w*.72/count)
            s.box(xx-.074,xx+.074,blade+ht/2,blade+ht/2+.035,mouth-2.65,mouth-.80,"gold")
        for side in (-1,1):
            s.box(x+side*w*.42-.30,x+side*w*.42+.30,depth-h*.5-.30,depth-h*.5+.30,
                  base+.3,mouth-1.2,"nickel")
        if usb_edge:s.v=[(w,-u,-v) for u,v,w in s.v]
        else:s.v=[(u,w,-v) for u,v,w in s.v]
        start=len(p.v);p.v.extend(s.v)
        p.faces.extend(tuple(i+start for i in f) for f in s.faces);p.m.extend(s.m);p.smooth.extend(s.smooth)
    receptacle(False,-11.9,7.65,15.0,6.18,28.30,16.15,"HDMI A")
    receptacle(True,19.60,5.88,8.02,2.48,46.53,40.93,"Micro USB")
    receptacle(False,-32.65,5.72,8.10,2.42,27.43,21.83,"Micro USB")
    # The 3.5 mm stereo jack uses its actual bore direction along +Y.
    jack=Mesh()
    jack.slab(rect(7.05,14.39,-9.16,-4.66,.22),14.9,27.90,"abs",[arc(10.27,-7.0,1.78,36)])
    jack.slab(arc(10.27,-7.0,2.50,36),27.00,28.90,"matte steel",[arc(10.27,-7.0,1.78,36)])
    # x,z,y -> x,y,z swaps the face winding. Invert to keep normals correct.
    k=len(p.v);p.v.extend((a,w,b) for a,b,w in jack.v)
    p.faces.extend(tuple(k+i for i in reversed(f)) for f in jack.faces);p.m.extend(jack.m);p.smooth.extend(jack.smooth)
    for x0,x1,y0,y1 in [(54.55,64.05,15.8,20.),(26.05,30.25,-19.1,-6.6)]:
        wide=(x1-x0)>(y1-y0)
        p.slab(rect(x0,x1,y0,y1,.21),-6.54,-4.70,"ivory")
        if wide:
            p.box(x0+.43,x1-.43,y0+.66,y0+1.53,-6.85,-6.53,"abs")
            for j in range(16):
                x=x0+.61+j*.53;p.box(x,x+.18,y0-.4,y0+.55,-5.18,-4.72,"nickel")
        else:
            p.box(x1-1.19,x1-.30,y0+.35,y1-.35,-6.85,-6.53,"abs")
            for j in range(22):
                y=y0+.45+j*.53;p.box(x0-.4,x0+.68,y,y+.18,-5.18,-4.72,"nickel")
    for u,v in [(228,391),(228,426)]:
        pack_box(p,u,v,32,27,-6.10,-4.70,"nickel",.31)
        x,y=xy(u+16,v+13.5);p.slab(arc(x,y,1.48),-6.85,-6.10,"gold")
    p.slab(rect(28.25,38.25,-34.7,-30.1,.31),-10.65,-4.70,"ivory",
           [rect(29.1,37.43,-33.96,-30.83,.12)])
    for j in range(4):
        a=30.23+2*j;p.box(a,a+.39,-32.67,-32.24,-10.37,-4.72,"gold")
    p.set(objects["display-parts"])

    f=Mesh()
    # Main display flex and the separate touch flex. The central dark area in
    # the photograph is fabric tape over the flex, not a second bare board.
    pack_box(f,313,421,132,82,-5.93,-5.66,"kapton",.35)
    pack_box(f,313,419,81,91,-6.99,-6.73,"rubber",.26)
    for j in range(39):
        u=396+j*1.03
        x,y=xy(u,429);a,b=xy(u+3.1,486)
        f.tube([(x,y,-5.952),(x,y-1.3,-5.952),(a,b+1.4,-5.952),(a,b,-5.952)],.041,"gold",4)
    for j in range(26):
        x,y=xy(314,422+3.25*j);a,b=xy(392,422+3.25*j)
        f.tube([(x,y,-7.007),(a,b,-7.007)],.077,"abs",4)
    pack_box(f,148,200,55,74,-5.84,-5.54,"kapton",.38)
    pack_box(f,159,214,35,36,-6.45,-5.84,"rubber",.26)
    f.box(63.46,67.65,20.09,25.09,-5.84,-1.13,"kapton")
    for k in range(10):
        y=20.34+k*.45;f.box(64.15,67.61,y,y+.16,-5.878,-5.84,"gold")
    f.set(objects["display-flex"])


def speaker_and_mic(objects):
    u=Mesh()
    cy,cz=-4.,-27.5
    outline=rect(cy-14.1,cy+14.1,cz-15.5,cz+15.5,2.05)
    # Enclosed cavity with a real driver well and a silver dome. Speaker face
    # looks left in Astro, towards the openings in the shell.
    u.slab(outline,-72.,-69.5,"abs",[arc(cy,cz,13.1,64)],axis="x")
    u.slab(outline,-69.5,-56.7,"abs",axis="x")
    u.slab(rect(cy-13.94,cy+13.94,cz-15.33,cz+15.33,2.05),-57.9,-57.4,"jet",axis="x")
    for k in (-1,1):
        y=cy+18.5*k
        p=rect(min(cy+13*k,y)-3.4,max(cy+13*k,y)+3.4,cz-4.6,cz+4.6,3.)
        u.slab(p,-65.61,-63.11,"abs",[arc(y,cz,1.2,20)],axis="x")
    # Revolved profiles make the surround catch a soft ring of light.
    n=72
    rings=[(.18,-71.89),(2.,-71.82),(4.7,-71.58),(7.1,-71.03),(8.85,-70.33),
           (9.4,-70.20),(10.3,-70.72),(11.2,-71.30),(12.,-71.41),(13.05,-70.79)]
    for i,((r,x),(r2,x2)) in enumerate(zip(rings,rings[1:])):
        a=[(x,cy+r*math.cos(k*TAU/n),cz+r*math.sin(k*TAU/n)) for k in range(n)]
        b=[(x2,cy+r2*math.cos(k*TAU/n),cz+r2*math.sin(k*TAU/n)) for k in range(n)]
        u.section(a+b,[(k,k+n,(k+1)%n+n,(k+1)%n) for k in range(n)],"cone" if i<4 else "rubber",True)
    u.slab(arc(cy,cz,.19,18),-71.9,-71.77,"cone",axis="x")
    # A short paired lead emerges from the end of the enclosure and turns
    # back toward the assembly. Full internal harness routing is unverified.
    for k,finish in enumerate(["red","jet"]):
        path=[(-68,cy-.56+k*1.12,-12),(-68,cy-.56+k*1.12,-10),(-67.7,cy-.55+k,-8.8),
              (-66.5,cy-.75+k,-8.1),(-63.7,cy-.95+k,-8),(-61,cy-.65+k,-8.3)]
        u.tube(path,.52,finish,10)
    u.set(objects["speaker"])
    objects["speaker"].data.transform(Matrix.Translation(SPEAKER_REGISTRATION))

    m=Mesh()
    # The SunFounder CN0029's black half-disc cap sits above the blue USB-A port.
    yc=-1.75;z=-26.72;xr=46.25
    outline=[(xr-.64,yc-9.50),(xr,yc-9.50)]
    outline += [(xr+9.50*math.cos(-math.pi/2+k*math.pi/44),yc+9.50*math.sin(-math.pi/2+k*math.pi/44)) for k in range(1,45)]
    outline += [(xr-.64,yc+9.5)]
    aperture=[arc(xr+dx,yc+dy,.45,14) for dx,dy in [(6.22,-1.52),(6.22,0),(6.22,1.52),(4.9,-.8),(4.9,.8),(7.52,0)]]
    m.slab(outline,z-3.49,z-2.61,"abs",aperture)
    m.slab(outline,z-2.61,z+3.49,"abs")
    # Stamped USB-A sleeve extends into the socket at assembly. It remains
    # with the mic as the two pieces separate, exposing the metal.
    m.box(33.75,45.67,yc-6,yc+6,z-2.26,z+2.26,"nickel")
    for yy in (yc-3.7,yc+1.8):
        m.box(38.61,40.7,yy,yy+1.8,z-2.30,z-2.255,"jet")
        m.box(38.61,40.7,yy,yy+1.8,z+2.255,z+2.30,"jet")
    m.box(33.72,33.75,yc-5.48,yc+5.48,z-1.79,z+1.79,"jet")
    m.box(33.69,33.72,yc-5.10,yc+5.10,z+.26,z+1.65,"abs")
    m.set(objects["mic-dongle"])


def _shield_profile(w,h,profile):
    x,y=w/2,h/2
    if profile=="A":
        return [(-x+.28,-y),(x-.28,-y),(x,-y+.30),(x,y-1.14),(x-1.08,y),(-x+1.08,y),(-x,y-1.14),(-x,-y+.30)]
    if profile=="micro":
        return [(-x+.16,-y),(x-.16,-y),(x,-y+.2),(x,y-.45),(x-.56,y),(-x+.56,y),(-x,y-.45),(-x,-y+.2)]
    return rect(-x,x,-y,y,.18)


def _pipe(m,cx,cy,w,h,z0,z1,finish,profile="usb",wall=.22):
    rim=_shield_profile(w,h,profile)
    outer=[(cx+a,cy+b) for a,b in rim]
    inner=[(cx+(1-2*wall/w)*a,cy+(1-2*wall/h)*b) for a,b in rim]
    m.slab(outer,z0,z1,finish,[inner])
    return outer


def _bridge_con(m,cx,cy,w,h,tip,board,kind):
    # The first few millimetres of each plug are a drawn, punched metal shell.
    # Behind its nose sits a black insulator, with contacts carried on one face.
    usb=kind=="USB A"
    micro=kind in ("Micro HDMI","Micro USB")
    finish="nickel" if "USB" in kind else "gold"
    profile="usb" if usb else ("micro" if micro else "A")
    wall=.16 if micro else .23
    _pipe(m,cx,cy,w,h,tip,board,finish,profile,wall)
    edge=tip+.35
    if usb:
        m.box(cx-w*.42,cx+w*.42,cy+.18,cy+h/2-.29,edge,board,"jet")
        for j in range(4):
            x=cx+(j-1.5)*2.0
            m.box(x-.38,x+.38,cy+.146,cy+.181,edge+.64,board,"gold")
        # The two spring-retention punches and the rolled longitudinal seam.
        for dy in (-1,1):
            for dx in (-1,1):
                q=cy+dy*(h*.5+.006)
                m.box(cx+dx*2.7-1.01,cx+dx*2.7+1.01,q-.01,q+.01,tip+3.2,tip+4.85,"jet")
    elif kind=="Micro USB":
        # The B plug has five contact ways in its keyed shell.
        m.box(cx-w*.38,cx+w*.38,cy+.22,cy+h/2-.18,edge+.31,board,"jet")
        for j in range(5):
            x=cx+(j-2)*.65
            m.box(x-.115,x+.115,cy+.18,cy+.23,edge+.50,board,"gold")
    else:
        # The hollow HDMI nose receives the socket's blade. Nineteen separate
        # contacts occupy two staggered banks inside the stepped metal opening.
        for side,n in ((-1,10),(1,9)):
            iz=cy+side*(h*.5-wall-.22)
            m.box(cx-w*.426,cx+w*.426,iz-.12,iz+.12,edge+.34,board,"jet")
            for k in range(n):
                x=cx+(k-(n-1)/2)*w*.081
                y=iz-side*.125
                m.box(x-w*.015,x+w*.015,y-.025,y+.025,edge+.54,edge+2.32,"gold")
    # Stamped retention slots and two shield halves meeting along the side.
    # These sit on the exposed broad and narrow faces, including when the
    # product camera looks along the edge of the display.
    if not usb:
        for side in (-1,1):
            face=cy+side*(h/2+.006)
            for dx in (-1,1):
                pos=cx+dx*w*.24
                m.box(pos-w*.055,pos+w*.055,face-.009,face+.009,tip+1.58,tip+2.36,"jet")
            m.box(cx-w*.32,cx+w*.32,face-.006,face+.006,board-2.20,board-2.10,"matte steel")
    for side in (-1,1):
        xx=cx+side*(w/2+.015)
        m.box(xx-.010,xx+.010,cy-.042,cy+.042,tip+.25,board-1.43,"matte steel")
    # Overlapping nickel/gold base folded over onto its through-soldered feet.
    _pipe(m,cx,cy,w+.30,h+.26,board-1.42,board,finish,profile,min(.23,wall+.07))
    for sign in (-1,1):
        x=cx+sign*(w/2-.5)
        m.slab(rect(x-.48,x+.48,cy-.95,cy+.95,.17),board+1.59,board+1.80,"nickel")
        m.slab(rect(x-.29,x+.29,cy-.63,cy+.63,.13),board+1.77,board+2.02,finish)


def screen_bridges(objects):
    """Waveshare kit adapters C and D. Local XY is the board face, Z its normal."""
    for hdmi in (True,False):
        mesh=Mesh()
        if hdmi:
            # Positions in the HDMI edge plane (X, depth behind glass).
            poly=[(-19.8,3.40),(-4.2,3.40),(-3.25,4.35),(-3.25,10.43),(-4.1,11.28),
                  (-10.25,11.28),(-10.95,11.98),(-10.95,18.61),(-11.72,19.38),(-21.68,19.38),
                  (-22.42,18.64),(-22.42,12.50),(-21.2,11.28),(-20.52,11.28),(-20.52,4.12)]
            ports=[(-11.90,7.65,13.88,4.46,21.16,"HDMI A"),(-17.45,15.76,5.82,2.16,24.58,"Micro HDMI")]
            silk=(-21.6,16.25)
            board=35.50
        else:
            # Positions in the USB edge plane (-Y, depth behind glass).
            poly=[(-5.82,15.10),(-5.16,14.44),(9.22,14.44),(9.92,13.74),(9.92,7.21),(13.22,5.90),(13.22,3.54),
                  (14.05,2.83),(23.49,2.83),(24.34,3.44),(24.34,10.20),(23.58,10.96),
                  (12.45,10.96),(11.80,11.61),(11.80,20.04),(11.04,20.80),(-5.03,20.80),(-5.82,20.01)]
            # The lower member of the Pi's stacked USB 3 sockets carries the
            # 4-contact USB 2 cable. TOUCH on the display uses Micro-B.
            ports=[(1.75,18.22,12.00,4.48,35.87,"USB A"),(19.60,5.88,6.82,1.80,41.96,"Micro USB")]
            silk=(8.45,16.10)
            board=53.31
        mesh.slab(poly,board,board+1.60,"cyan pcb",edge="substrate")
        # Solder mask overlaps the cut edge slightly; FR4 remains visible in
        # the center between the two copper-clad surface layers.
        mesh.slab(poly,board-.019,board+.062,"cyan pcb")
        mesh.slab(poly,board+1.535,board+1.618,"cyan pcb")
        for x,y,w,h,tip,kind in ports:
            _bridge_con(mesh,x,y,w,h,tip,board,kind)
        # Raised copper pathways under the blue mask and exposed solder tails
        # on the reverse are visible on the two otherwise bare passive boards.
        a,b=ports
        count=8 if hdmi else 4
        for k in range(count):
            zz=board+1.637
            if hdmi:
                t=(k-(count-1)/2)*.39
                path=[(a[0]+t,7.8,zz),(-12.3+t,9.4,zz),(-16.8+t,13.88,zz),(-16.8+t,15.6,zz)]
            else:
                t=(k-1.5)*.52
                path=[(1.8+t,18.45,zz),(7.8+t,18.45,zz),(11.08+t,15.17,zz),
                      (11.08+t,10.95,zz),(14.28+t,7.75,zz),(19.3+t,7.75,zz),(19.3+t,6.1,zz)]
            mesh.tube(path,.073 if hdmi else .093,"blue routing",5)
            for px,py,_ in (path[0],path[-1]):
                mesh.slab(rect(px-.105,px+.105,py-.39,py+.39,.084),zz+.02,zz+.145,"nickel")
        mesh.label("C" if hdmi else "D",*silk,board+1.65,2.26,"ink")
        if hdmi: mesh.v=[(u,w,-v) for u,v,w in mesh.v]
        else: mesh.v=[(w,-u,-v) for u,v,w in mesh.v]
        mesh.set(objects["bridge-hdmi" if hdmi else "bridge-usb"])


def apply_peripheral_detail(objects):
    """Replace only the render geometry of the matching assembly objects."""
    electronics(objects)
    display(objects)
    screen_bridges(objects)
    speaker_and_mic(objects)
