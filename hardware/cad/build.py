"""Generate the enclosure STEP assembly and eight print-oriented binary STLs."""
import argparse
import re
from pathlib import Path

import cadquery as cq
import numpy as np
import trimesh

from case import parts
from common import to_mesh


def build(out):
    out.mkdir(parents=True, exist_ok=True)
    mesh_dir = out / "stl"
    mesh_dir.mkdir(exist_ok=True)
    assembly = cq.Assembly(name="Astro")
    for name, shape, orientation in parts():
        if not name.startswith("g"):
            assembly.add(shape, name=name)
        vertices, faces = to_mesh(shape, tol=0.03, ang=0.15)
        mesh = trimesh.Trimesh(vertices, faces, process=True)
        mesh.apply_transform(orientation)
        mid = mesh.bounds.mean(axis=0)
        mesh.apply_translation([-mid[0], -mid[1], -mesh.bounds[0, 2]])
        if not (mesh.is_volume and len(mesh.split(only_watertight=False)) == 1
                and np.isfinite(mesh.vertices).all()):
            raise ValueError(f"Invalid print mesh for {name}")
        mesh.export(mesh_dir / f"{name}.stl")
        print(name, "×".join(f"{x:.1f}" for x in mesh.extents), "mm", flush=True)
    step = out / "astro-enclosure.step"
    assembly.export(str(step))
    data = step.read_text(encoding="ascii")
    # Remove exporter workstation and generation-time metadata from the ISO 10303 header.
    header, body = data.split("ENDSEC;", 1)
    header, n = re.subn(r"FILE_NAME\s*\(.*?\)\s*;", (
        "FILE_NAME('astro-enclosure.step','2000-01-01T00:00:00',"
        "(''),(''),'CadQuery','Open CASCADE','');"
    ), header, count=1, flags=re.S)
    if n != 1:
        raise ValueError("Unrecognized STEP header")
    step.write_text(header + "ENDSEC;" + body, encoding="ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("build"))
    build(parser.parse_args().out)
