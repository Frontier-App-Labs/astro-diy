# Fit and assembly

Use the [parts list](PARTS.md) and [slicer settings](README.md#slicing). Shut down the Pi and disconnect all power before fitting, adjusting or removing hardware. Work on a clean surface. Handle the display by the module edges and keep the glass, flex cables and board components free of pressure.

## Fit checks before the full print

| Gauge | How to use it | Pass condition |
| --- | --- | --- |
| Screw coupon | Try an M3 × 10 screw by hand. One, two and three notches mark 2.7, 2.8 and 2.9 mm pilot holes. Check the head seat and the separate thin-wall pilot as well. | The 2.9 mm production pilot holds securely without splitting its wall. The screw head sits flat. If another pilot suits your printer, change the CAD pilot or calibrate hole size and reprint the gauge. |
| Glass ring | Place the gauge front down on a clean, smooth surface protected against scratches. Lower the bare glass into the rear chamfer. Do not press the display into position. | All edges clear. The glass is level with the gauge front, with approximately 0.3 mm clearance per side when centred. A corner that binds or an uneven gap calls for calibration or a pocket adjustment. |
| Mount seat | Rest the display glass down on a lint-free cloth. Lower the gauge squarely over the assembled board stack with its flat seat toward the screen. Try the four original screen screws by hand. | The gauge sits on all four brass standoffs without rocking. Each screw starts freely and seats before bottoming. The gauge clears both bridges, the display flex, the speaker connector and the power adapter. |

Stop if any check fails. Verify module revision, printer calibration, actual screw dimensions and clearance before modifying the model or printing the body. Check connector clearance by hand again during assembly.

![Exploded Astro enclosure with the braced print-file heel and snap-in grille](images/05-Assembly.jpg)

The heel detail shows the two upper mounting tabs and their sloped braces. The grille detail shows its inside face.

## Bench connections

With wall power disconnected, make these connections before seating the boards in the enclosure.

| Connection | Route and bench check |
| --- | --- |
| Picture and audio | Fit Waveshare HDMI bridge **C** between the Pi micro-HDMI socket it aligns with and the display HDMI input. On first boot, set the display to landscape and select the HDMI audio output. Verify the image orientation and sound. |
| Touch and microphone | Fit USB bridge **D** between the display’s touch port and the lower Pi USB 3 socket. Fit the compact USB mic in the upper socket. Check touch near all four corners and record a short local audio test. |
| Speaker | Use the display revision’s labeled speaker output and matching harness. Connect the one 8 Ω speaker to the two terminals of a single speaker channel. Leave the other channel unused. Do not join channels or assume that a return terminal is ground. |
| Cooling and storage | Connect the cooler’s four-wire plug to the Pi 5 fan header. If using the X1001, fit the SSD and link the board to the Pi’s PCIe connector with its kit ribbon. Check latch and contact orientation in [Geekworm’s X1001 installation guide](https://wiki.geekworm.com/X1001). |
| Power | The supply feeds the Pi USB-C power socket through the extension and right-angle adapter. Test the complete cable path under load before closing the heel. |

## Assemble the enclosure

1. **Bench-test the electronics.** Connect the display, touch bridge, cooler, HAT, SSD, microphone and speaker per their vendor instructions. Check the picture, touch, recording, playback, storage and fan. Shut down and unplug. Fit the compact USB-C adapter with its receptacle pointing behind the board.
2. **Route the speaker lead.** Place the display glass-down on the cloth. Run the connected lead between the display board and Pi toward the end opposite the USB/Ethernet bay. Temporarily secure the speaker on top of the unpowered stack with removable tape, ears pointing along the screen’s long axis. Keep all contacts and flex cables clear.
3. **Seat the body.** Lower the body straight over the stack, flat display seat down, with the port bay at the USB/Ethernet end. It must rest on all four corner standoffs. Start the four original **M2.5 screen screws** loosely. Leave a little movement for centring.
4. **Attach the visor.** Lay the visor front down on the cloth. Lower the supported body/display assembly glass-first into the visor’s rear chamfer. Align the outlines. Drive **four M3 × 10** screws from inside the body into the ring along the outward-leaning pilot axes. Tighten lightly and evenly with a hand driver. Centre the glass in the opening, then gently snug the four display screws. Stop if the glass binds or the back of a screw bottoms out.
5. **Seat the speaker.** Remove the temporary tape. Stick one bumper to the middle of the speaker’s back, opposite its sound face. Feed the lead sideways into the open slit in the seat plate. Slide the speaker into the left ear between its guides, sound face toward the grille, lead end toward the glass. The bumper should compress slightly against the stop. Tuck slack away from the fan and screws.
6. **Fit the back plate.** Route the fan lead flat. Lower the plate squarely into the rim. Its port-side flap enters the slot, the radio clears the opening, and the power adapter appears at the notch. Leave the two upper screw holes empty.
7. **Route power and fit the heel.** Support the adapter as you insert the straight extension through the plate notch. With wall power disconnected, dry-fit the supply plug in the far end of the extension. Arrange the joint in the heel hollow with strain relief and a gentle bend. Slide the heel from behind and below. Its sole goes under the chin, its lower bosses enter the body recesses, and its two upper tabs align above the plate holes. No wires should be caught between the parts.
8. **Secure the heel.** With the display protected, reach through the open bottom. Start **two M3 × 10** screws through the lower bosses into the body. Then start **two M3 × 10** screws through the upper tabs and plate into the body. Hand-tighten until the parts seat. If a screw resists immediately, back out and check its axis. Excess torque strips printed threads.
9. **Fit feet and cable.** Clear support from all four underside recesses and apply the remaining four bumpers. Seat the power cable in the channel on the heel’s left side. It has separate seats for roughly 3–3.4 mm and 4.2–5 mm cable diameters. An incompatible cable needs different strain relief or a CAD change. Secure slack near the unit and keep the open bottom and rear grille clear.

10. **Seat the port grille.** Plug in low-profile dongles first. Press the slotted face into the right-side frame until all four hooks engage. Lift at the rear notch for removal. Leave the bay open when a USB or Ethernet plug projects beyond the rim.

## First power and service

Set the enclosure on a firm, level surface with air space behind it. Confirm that it stands on all four feet without rocking. Check the glass gap, display flex, fan lead, USB-C connector and SSD retainer before powering on. Repeat the picture, touch, sound and fan tests. Under your intended workload, check temperature and the Pi’s undervoltage and throttling indicators. If the fan stalls, a plug becomes hot, or the system reports undervoltage or throttling, shut down and inspect cooling and the entire power path.

For service, shut down and unplug wall power. Remove the two upper tab screws and two lower boss screws, then slide the heel away. Support the adapter and withdraw the extension by its plug body before lifting the plate. Lift the speaker from its cradle to clear the screwdriver path to screen screw B. Screw D sits in the round pocket on the port side. The microSD slot, display buttons and Pi power button are inside this enclosure. Support the unit when removing a USB plug and carry it by the body or heel.
