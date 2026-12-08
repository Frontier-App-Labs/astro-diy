# Third-party components and notices

The personal-build license applies to Frontier’s original work. These components have separate terms. You keep the rights their authors grant.

| Component | Source and terms |
| --- | --- |
| Raspberry Pi 5 geometry | Raspberry Pi Ltd’s manufacturer CAD, converted to a mesh. See the [source, transformation notes](models/src/models/raspberry-pi/SOURCES.md) and [MIT license and accuracy notice](models/src/models/raspberry-pi/LICENSE.txt). |
| JST connector geometry | René Pöschl’s B2B-XH-A model from the [KiCad 3D library](https://github.com/KiCad/kicad-packages3D/blob/master/Connector_JST.3dshapes/JST_XH_B2B-XH-A_1x02_P2.50mm_Vertical.wrl). The exporter places the original geometry. KiCad publishes its [current library licensing policy](https://www.kicad.org/libraries/license/) alongside the preserved notices. The [library license and design exception](models/src/vendor/kicad/LICENSE.md) and [CC BY-SA 4.0 text](models/src/vendor/kicad/CC-BY-SA-4.0.txt) accompany the model. These notices also apply to the component geometry embedded in the GLB. |
| Astro Face fonts | The font files are distributed with their original notices in the software package. See the license files beside the fonts. |
| Waveshare display and adapters | Original illustrations use dimensions and visual references from the [Waveshare model documentation](https://www.waveshare.com/wiki/5.5inch_1440x2560_LCD). Waveshare’s original STEP files and product photographs are available from the manufacturer. |
| Storage and cooling | Original reference models follow [Geekworm’s X1001 documentation](https://wiki.geekworm.com/X1001), the [52Pi Armor Lite V5 drawings](https://wiki.52pi.com/index.php?title=ZP-0166) and the 2280 drive footprint. |

[OpenClaw](https://openclaw.ai/) and [Home Assistant](https://www.home-assistant.io/) are independently maintained projects. Install them from their official distributions. Their code, names and trademarks remain subject to their respective licenses and policies. Dependencies installed by the package managers also retain their own licenses. No certification or sponsorship is claimed.

Optional local hearing uses [Vosk](https://alphacephei.com/vosk/) and the user-supplied English model listed in the [Vosk model catalog](https://alphacephei.com/vosk/models). Optional voice activity detection uses [Silero VAD](https://github.com/snakers4/silero-vad), NumPy and ONNX Runtime. The setup guide identifies the compatible model variant. No model weights are distributed in this repository.
