# Astro DIY

**A countertop assistant you can build on a Raspberry Pi 5.** Print the four-piece enclosure, assemble the display and electronics, and run Astro Face on your own hardware.

![Astro with its angled touch screen and vented white enclosure](docs/images/astro.webp)

The removable right-side grille snaps over low-profile USB dongles. Lift it out for a wired connection. [Meet Astro at Frontier App Labs](https://frontierapplabs.com/astro) or download the [illustrated print and build guide](hardware/Astro-Build-Guide.pdf).

## Choose a place to start

| If you want to… | Start here |
| --- | --- |
| Work out what to buy | [Parts list and compatibility](hardware/PARTS.md) |
| Print the enclosure | [Printing guide](hardware/README.md) · [STL files and fit gauges](hardware/models/stl/) |
| Assemble the unit | [Assembly and service guide](hardware/ASSEMBLY.md) |
| Change a part or inspect the stack | [Parametric CAD](hardware/cad/) · [STEP enclosure](hardware/models/astro-enclosure.step) · [3D assembly and electronics](models/README.md) |
| Run the interface on your Pi | [Astro Face software and setup](software/README.md) |
| Run Home Assistant locally and connect your OpenClaw gateway | [Home control and permissions](docs/home-control.md) |
| Share a fix or report a fit problem | [Contribution guide](CONTRIBUTING.md) |

## The reference build

A 5.5-inch Waveshare touch screen sits above a Pi 5, active cooler, NVMe HAT and 1 TB SSD. The two small boards behind the screen connect HDMI video and USB touch. A speaker and USB microphone handle audio. Astro Face brings the interface together with your OpenClaw configuration and Home Assistant devices.

![Rear of the Waveshare touch screen with the HDMI and USB adapters removed](docs/images/display.webp)

**Build status.** An earlier enclosure was printed and assembled. The current heel braces its two mounting tabs against the sidewalls. The braced heel and removable grille still await physical fit checks. Print the gauges and check your own components before committing to a full set.

## Personal use and contributions

You can make Astro for yourself, modify the design and share improvements. For-profit sales of Frontier’s design or software require separate permission. Read the [personal-build license](LICENSE), [third-party notices](THIRD-PARTY.md) and [contribution terms](CONTRIBUTING.md).

This repository contains build source and sample configuration. Supply your own Pi, accounts, credentials and household configuration. Keep those details out of issues and pull requests.
