# Astro's computer and cooler

The board is the manufacturer’s Raspberry Pi 5 Model B CAD. The original ZIP includes Raspberry Pi Ltd’s MIT licence and a model accuracy notice. Both are preserved in [LICENSE.txt](LICENSE.txt). The board, connectors, header pins and surface-mounted components retain the manufacturer's relative positions and colors. The compact mesh is for rendering. The enclosure design continues to use the hardware repository's own fit checks.

- [Raspberry Pi 5 manufacturer CAD and mechanical drawing](https://pip.raspberrypi.com/categories/892-raspberry-pi-5)
- [52Pi Armor Lite V5 ZP-0166 gallery and dimensioned drawing](https://wiki.52pi.com/index.php?title=ZP-0166)

The cooler is an original visual reconstruction made from 52Pi’s photos and drawing and the prototype’s documented mounting positions. It includes the finned aluminum extrusion, frameless fan, supports and four-wire connector. Fin spacing, blade pitch and the curve of the wire are illustrative. The external CAD uses millimetres and is registered to the Pi solder face 12.75 mm behind the touch glass. A half-turn around X places the power connectors on the upper edge of the screen and the USB/Ethernet stack on its right.

The embedded `pi5.npz` was tessellated from the [official STEP release with graphics](https://pip-assets.raspberrypi.com/categories/892-raspberry-pi-5/documents/RP-010082-CA-1-rpi-5%203D%20STEP%20-%20With%20Graphics%20large%20file.zip). The ZIP has SHA-256 `1b38b554a317411bc60604f066ae004273e6c857778ecf997925ea0b56b44e0b`. Open Cascade read the STEP assembly with colors and tessellated it to a glTF intermediate at 0.09 mm deflection and 0.46 rad angular deflection. The offline render asset preserves all 27 material colors and simplifies individual curved surfaces for video. The registered bare substrate spans X −43.25 to +41.75 mm and Y −28.75 to +27.25 mm. The USB/Ethernet housings face +X, and the power and micro-HDMI connections face +Y.
