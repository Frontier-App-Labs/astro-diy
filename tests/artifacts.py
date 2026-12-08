"""Verify the mechanical release without needing to install Blender or CadQuery."""
import gzip
import io
import json
import posixpath
import re
import struct
import unittest
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


sys.path.insert(0, str(ROOT / "tools"))
from package_prints import package


class MechanicalRelease(unittest.TestCase):
    def test_standalone_print_kit(self):
        target = io.BytesIO()
        package(target)
        with zipfile.ZipFile(target) as z:
            names = set(z.namelist())
            self.assertEqual({p.relative_to(ROOT).as_posix() for p in (ROOT / "hardware/models/stl").glob("*.stl")},
                             {n for n in names if n.endswith(".stl")})
            for path in ("hardware/PARTS.md", "hardware/ASSEMBLY.md", "hardware/README.md", "LICENSE", "THIRD-PARTY.md"):
                self.assertIn(path, names)
            for name in names:
                self.assertEqual(z.read(name), (ROOT / name).read_bytes())
                if not name.endswith(".md"):
                    continue
                # Follow local Markdown image and document links in the unzipped guide.
                for link in re.findall(r"\]\(([^ )]+)\)", z.read(name).decode()):
                    local = link.split("#", 1)[0]
                    if not local or "://" in local:
                        continue
                    path = posixpath.normpath(posixpath.join(posixpath.dirname(name), local))
                    self.assertTrue(path in names or any(n.startswith(path + "/") for n in names),
                                    f"{name} links to missing {link}")

    def test_print_meshes(self):
        meshes = sorted((ROOT / "hardware/models/stl").glob("*.stl"))
        self.assertEqual(len(meshes), 8)
        for p in meshes:
            with self.subTest(p=p.name):
                payload = p.read_bytes()
                self.assertGreater(len(payload), 84)
                triangles = struct.unpack_from("<I", payload, 80)[0]
                self.assertGreater(triangles, 10)
                self.assertEqual(84 + triangles * 50, len(payload))

    def test_assembly(self):
        blob = (ROOT / "models/astro-assembly.glb").read_bytes()
        magic, version, total, count, kind = struct.unpack("<4s4I", blob[:20])
        self.assertEqual((magic, version, total, kind), (b"glTF", 2, len(blob), 0x4E4F534A))
        scene = json.loads(blob[20:20+count])
        credits = scene["asset"]["copyright"]
        for path in ("LICENSE", "models/src/models/raspberry-pi/LICENSE.txt", "models/src/vendor/kicad/LICENSE.md"):
            self.assertIn((ROOT / path).read_text().strip(), credits)
        self.assertIn("René Pöschl", credits)
        nodes = {n["name"] for n in scene["nodes"]}
        parts = json.loads((ROOT / "models/base/assembly.json").read_text())
        self.assertEqual({p["name"] for p in parts["parts"]} | {"ssd-retainer"}, nodes)
        self.assertIn("bay-cover", nodes)
        self.assertEqual(parts["units"], "mm")
        self.assertTrue(all("uri" not in buf for buf in scene["buffers"] + scene.get("images", [])))
        for p in parts["parts"]:
            self.assertTrue((ROOT / "models/base" / p["file"]).is_file())

    def test_source_models(self):
        with zipfile.ZipFile(ROOT / "models/src/models/raspberry-pi/pi5.npz") as z:
            self.assertTrue(all(re.fullmatch(r"[a-z0-9_-]+\.npy", n) for n in z.namelist()))
        with gzip.open(next((ROOT / "models/src/vendor/kicad").glob("*.wrl.gz")), "rb") as f:
            self.assertTrue(f.readline().startswith(b"#VRML"))

if __name__ == "__main__":
    unittest.main()
