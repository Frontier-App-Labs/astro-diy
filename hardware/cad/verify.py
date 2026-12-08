"""Check the exported assembly and eight prints without a physical printer."""
import argparse
from pathlib import Path

import cadquery as cq
import numpy as np
import trimesh

NAMES = (
    "01-visor-ring", "02-body", "03-lid", "04-heel", "05-bay-cover",
    "g1-gauge-ring", "g2-gauge-seat", "g3-gauge-screw",
)


def check(folder, reference=None):
    folder = Path(folder)
    stls = folder / "stl"
    if {p.stem for p in stls.glob("*.stl")} != set(NAMES):
        raise ValueError("Expected exactly four shell parts, a port grille and three gauges")
    for name in NAMES:
        path = stls / f"{name}.stl"
        mesh = trimesh.load_mesh(path)
        if not (np.isfinite(mesh.vertices).all() and mesh.is_volume
                and len(mesh.split(only_watertight=False)) == 1):
            raise ValueError(f"{name} is not a single closed solid")
        if abs(mesh.bounds[0, 2]) > 0.01:
            raise ValueError(f"{name} does not start on the print bed")
        if reference:
            original = trimesh.load_mesh(Path(reference) / "stl" / path.name)
            if not (np.allclose(original.bounds, mesh.bounds, rtol=0, atol=0.05)
                    and np.isclose(original.volume, mesh.volume, rtol=0.001)):
                raise ValueError(f"{name} differs from the reference model")
        print(f"{name} passed")
    assembly = cq.importers.importStep(str(folder / "astro-enclosure.step"))
    solids = assembly.solids().vals()
    if len(solids) != 5 or any(not s.isValid() or s.Volume() <= 0 for s in solids):
        raise ValueError("Expected five valid STEP solids")
    print("STEP assembly passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--reference", type=Path)
    args = parser.parse_args()
    check(args.folder, args.reference)
