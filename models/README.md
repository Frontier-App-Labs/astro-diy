# Explore the assembly

Open [astro-assembly.glb](astro-assembly.glb) in Blender or another glTF 2.0 viewer. The assembled model uses meters, and each component is individually selectable. In Blender, hide the visor, body, back plate and heel in the Outliner to inspect the stack behind the glass. The model shows the screen powered off. The GLB carries the Frontier, Raspberry Pi and KiCad notices in its glTF asset copyright field.

| What to inspect | What the model shows |
| --- | --- |
| Display assembly | Glass, metal LCD back, display board, mounting points, flex, HDMI adapter C and USB touch adapter D |
| Computer and storage | Raspberry Pi 5, cooler, Geekworm X1001, PCIe ribbon, M.2 socket, 1 TB 2280 SSD and retainer |
| Enclosure and audio | Visor, body, back plate, braced heel, removable port grille, speaker, pad and USB microphone |

The electronic models help you understand orientation, fit and assembly. Fine features and finishes vary by supplier. Purchase the electronics separately. Use the [print files](../hardware/models/stl/) for fabrication and the [editable hardware source](../hardware/cad/) for enclosure changes.

## Regenerate the visual model

From the repository root, with Blender 5.2 installed, run:

```sh
blender -b --python-exit-code 1 -P models/export.py
```

The exporter reads the millimeter geometry and assembly transform in [base](base). It adds details from [src](src), then writes a self-contained GLB. It needs no network connection. The Raspberry Pi mesh and KiCad connector keep their original terms. See [third-party notices](../THIRD-PARTY.md).
