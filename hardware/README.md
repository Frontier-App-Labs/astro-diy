# Astro enclosure

Build a 35° desktop enclosure for a Raspberry Pi 5 and a bare Waveshare 5.5-inch 1440 × 2560 HDMI touch display. The front ring frames the glass, the body carries the electronics, a removable back plate closes the body, and the hollow heel supports the assembly.

![The four shell parts, snap-in grille and three gauges in their print orientations](images/printed-parts.png)

1. Check your electronics against the [bill of materials](PARTS.md).
2. Download the [eight STL files](models/stl/) and print the three fit gauges first. The [fit and assembly guide](ASSEMBLY.md) explains what each one must prove.
3. Print the four enclosure parts, then fit and power-test the complete unit. The digital models have been validated. Physical fit, cooling and print quality must be checked on each build.

[Meet Astro and watch it in action at Frontier App Labs](https://frontierapplabs.com/astro).

## Removable port grille

![The grille fitted over the USB and Ethernet bay](images/astro-grille.jpg)

Print the grille with the slotted face up. Its four clips catch behind the opening. The notch at the back lets you lift it out. Leave the bay open for wired Ethernet or long USB plugs. The design allows a dongle to project about 26 mm from its port. The [illustrated build guide](Astro-Build-Guide.pdf) shows both faces and the installation.

[View all nine angles of the final enclosure](images/gallery.jpg).

## Slicing

All STLs use millimetres, sit on the bed at Z = 0, and include their print orientation. Start at **100% scale**. Calibrate your own printer with the gauges. Changes to the glass pocket or screw pilot can be made independently in [case.py](cad/case.py).

| Print | Bed orientation | Approximate extents in mm (X × Y × Z) | Supports |
| --- | --- | --- | --- |
| [Screw coupon](models/stl/g3-gauge-screw.stl) | Flat, notches up | 46 × 12 × 10 | Off |
| [Glass gauge](models/stl/g1-gauge-ring.stl) | Back down, opening up | 149 × 83 × 9 | Off |
| [Mount gauge](models/stl/g2-gauge-seat.stl) | Display seat down | 150 × 98 × 3 | Off |
| [Visor ring](models/stl/01-visor-ring.stl) | Back down, bevel up | 152 × 99 × 11 | Off |
| [Body](models/stl/02-body.stl) | Display seat down | 150 × 98 × 39 | Off |
| [Back plate](models/stl/03-lid.stl) | Outside face down | 146 × 74 × 14 | Off |
| [Port grille](models/stl/05-bay-cover.stl) | Slotted outer face up | 30.3 × 58.2 × 2.6 | Off |
| [Heel](models/stl/04-heel.stl) | Sole down | 149 × 109 × 71 | Build-plate tree supports inside hollow |

For PETG with a 0.4 mm nozzle, start with 0.20 mm layers, three walls, six top layers and five bottom layers. The design assumes about 18% infill in the frame, body and plate, and 60% in the heel for stability. For the heel, preview build-plate-only tree supports under the inner roof. The reference Ender-3 V3 KE G-code prints an eight-line brim around each support foot. The two upper tabs stand on sloped braces. Keep the visible outer surfaces clear. Remove all support from the four bumper recesses and screw passages before assembly. Use temperatures, cooling and bed adhesion appropriate to your filament and printer. A brim or skirt needs additional bed area.

## Editable CAD

[astro-enclosure.step](models/astro-enclosure.step) contains the four main enclosure solids and optional port grille in their assembled positions, in millimetres. The [parametric sources](cad/) generate the assembly and the three independent fit gauges. No external CAD models are required. Drawings for the supported electronics are linked in the [parts list](PARTS.md).

From the `hardware` directory, use CPython 3.12 in a virtual environment on a system supported by the CAD dependencies. The following was tested on Linux x86-64.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python cad/build.py --out build
python cad/verify.py build --reference models
```

The output directory contains `astro-enclosure.step` and `stl/`. The verifier checks the STEP solids, mesh topology, bed placement and dimensions. Comparison against the supplied models also checks volume and bounds within a small numerical tolerance. Omit `--reference models` to validate intentional design changes.

The case geometry lives in [case.py](cad/case.py). Start with `GLASS_GAP` for clearance around the glass or `PILOT` for printed threads. [fit.py](cad/fit.py) contains nominal envelopes for the display, connectors and speaker. The centre of the display glass is the assembly origin. Positive X points toward the Pi USB/Ethernet end, positive Y toward its USB-C/HDMI edge, and positive Z out of the glass.

Personal-build terms are in the repository [license](../LICENSE).
