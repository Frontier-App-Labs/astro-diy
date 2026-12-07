# Bill of materials

The enclosure fits a specific **bare display module and board stack**. Two products with the same screen diagonal can have different glass dimensions, mounting holes and bridge boards. Check the model and the three gauges before committing to the long prints.

## Electronics

| Quantity | Part | Fit or connection |
| --- | --- | --- |
| 1 | Raspberry Pi 5, 8 GB | The large port bay faces the Pi’s USB-A and Ethernet sockets. Fit the boot medium before closing the case. |
| 1 kit | Waveshare **5.5inch 1440x2560 LCD**, HDMI/USB touch | Use the bare display, its four brass corner standoffs, original M2.5 screws, Pi mounting hardware and HDMI-to-micro-HDMI bridge **C** and USB touch bridge **D** from the [kit parts list](https://www.waveshare.com/5.5inch-1440x2560-LCD.htm). The nominal glass measures 140.40 × 74.76 mm with 4 mm corner radii. The case does not surround the vendor’s outer housing. |
| 1 | GeeekPi Armor Lite V5 active cooler, or a checked equivalent | Fit the fan and dress its lead flat. Different coolers can foul the back plate or change airflow. |
| 1 | 3 W, 8 Ω enclosed speaker in the DWEII mini cavity form | The body envelope is about 31 × 28.2 × 15.3 mm, excluding mounting ears. Waveshare lists a four-pin speaker header. Obtain the mating harness for your display revision and verify which pair serves one speaker channel. Aim for about 155 mm of lead. A 50 mm, two-pin JST-PH 2.0 mm extension is an option only on a matching two-pin speaker lead. Check polarity end to end. |
| 1 | USB-C supply suitable for Raspberry Pi 5 | The official 27 W supply is a reference. The adapter and extension also need to support 5 A. |
| 1 each | Geekworm X1001 NVMe HAT and 1 TB M.2 2280 SSD | Use the board kit’s PCIe ribbon, standoffs and SSD screw. The model expects 17 mm spacers between the Pi and X1001. Check the drive’s documented peak power. [Geekworm rates the ribbon supply at 5 W](https://wiki.geekworm.com/X1001#How_to_Power). A higher-power drive may need the board’s optional keyed 5 V harness, which is sold separately and needs a clearance check. A microSD build can omit the HAT and SSD. |
| 1 | SunFounder CN0029 compact USB microphone | The display touch bridge occupies the lower USB 3 port. A short mic can use the upper port. Check the shell opening before substituting another microphone. |

## Fasteners, power routing and tools

| Quantity | Part | Where it goes |
| --- | --- | --- |
| 8 | M3 × 10 mm machine screws, flat underside, pan/button/socket head | Four through the body into the visor, two through the heel’s lower bosses into the body, two through its upper tabs and the back plate into the body. The tightest head seat is 6.2 mm. No nuts or inserts. |
| 4 | Original M2.5 display mounting screws | Through the 2.4 mm body seat into the brass display standoffs. The model assumes 4–6 mm length under head and head diameter up to about 5.0 mm. Verify length and engagement against the actual standoffs. |
| 5 | Self-adhesive domed rubber bumpers, 12.7 mm diameter × 3.5 mm high (SJ5302 size) | Four on the heel, one on the back of the speaker. |
| 1 | Compact up/down 90° USB-C male-to-female adapter, 5 A rated | In the Pi’s power socket with the female socket facing the back. Target envelope outside the Pi socket is at most 12.5 × 12.7 × 8.1 mm. |
| 1 | Straight USB-C male-to-female extension, 10–20 cm, 5 A rated | The male overmould should fit within about 12.85 mm wide × 7 mm thick × 35 mm long. Its free connector sits inside the heel. Dry-fit the joint and cable bend. |

Use a clean lint-free cloth, calipers, a matching hand driver with a shaft no more than 4.5 mm thick and at least 60 mm long, a short matching driver or hex key for the upper heel tabs, and nonconductive removable tape.

## Vendor references

Use the manufacturer’s downloads to check the board revision or obtain a third-party drawing, model or driver. These resources carry their own terms.

- [Waveshare display specifications, dimensional drawings, 3D models and setup guide](https://www.waveshare.com/wiki/5.5inch_1440x2560_LCD)
- [Raspberry Pi 5 mechanical drawings, STEP models and product brief](https://pip.raspberrypi.com/categories/892-raspberry-pi-5)
- [Geekworm X1001 installation guide](https://wiki.geekworm.com/X1001)
