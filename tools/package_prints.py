"""Build the standalone print download from the checked-in release files."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
# Keep local builds, printer profiles, configuration and generated files out of releases.
FILES = (
    "LICENSE", "THIRD-PARTY.md",
    "models/src/models/raspberry-pi/SOURCES.md", "models/src/models/raspberry-pi/LICENSE.txt",
    "models/src/vendor/kicad/LICENSE.md", "models/src/vendor/kicad/CC-BY-SA-4.0.txt",
    "hardware/README.md", "hardware/PARTS.md", "hardware/ASSEMBLY.md",
    "hardware/Astro-Build-Guide.pdf", "hardware/images/astro-grille.jpg", "hardware/images/gallery.jpg",
    "hardware/images/05-Assembly.jpg", "hardware/images/printed-parts.png", "hardware/requirements.txt",
    "hardware/models/astro-enclosure.step",
    *(f"hardware/cad/{name}.py" for name in ("build", "case", "common", "fit", "verify")),
    *(f"hardware/models/stl/{name}.stl" for name in (
        "01-visor-ring", "02-body", "03-lid", "04-heel", "05-bay-cover",
        "g1-gauge-ring", "g2-gauge-seat", "g3-gauge-screw")),
)


def package(target):
    with ZipFile(target, "w") as archive:
        for name in FILES:
            entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path, help="Output path for astro-print-files.zip")
    package(parser.parse_args().target)
