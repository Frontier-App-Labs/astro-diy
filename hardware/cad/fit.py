"""Nominal display, connector and speaker envelopes used by the case. Millimetres.
Coordinates are relative to the centre of the front glass.
"""
DIMENSIONS = {
    "display_boss_top_depth": 8.75,
    "display_corner_A_x": -62.0,
    "display_corner_A_y": -30.65,
    "display_corner_B_x": -61.83,
    "display_corner_B_y": 16.75,
    "display_corner_C_x": 48.21,
    "display_corner_C_y": 31.71,
    "display_corner_D_x": 60.08,
    "display_corner_D_y": -31.0,
    "display_speaker_header_x_max": 38.25,
    "display_speaker_header_x_min": 28.25,
    "display_speaker_header_y_max": -30.1,
    "display_speaker_header_y_min": -34.7,
    "glass_corner_r": 4.0,
    "glass_h": 74.76,
    "glass_w": 140.4,
    "mic_hole_x": 52.5,
    "pi_usb3_stack_y_max": 5.5,
    "pi_usb3_stack_y_min": -9.0,
    "speaker_body_h": 15.3,
    "speaker_body_l": 31.0,
    "speaker_body_w": 28.2,
    "speaker_driver_opening_d": 27.0
}

def H(key):
    return DIMENSIONS[key]


MOUNT_BACK = H("display_boss_top_depth") + 2.4
SCREEN_SCREW_HEAD = (4.6, 1.8)
SPEAKER = {"x_face": -72.0, "y": -4.0, "d0": 12.0}
ADAPTER = {"x": -32.05, "w": 12.7, "y0": 29.0, "y1": 41.5, "d0": 11.75, "d1": 19.85}
PSU_PLUG = {"w": 12.85, "t": 7.0, "len": 24.0, "cable_d": 4.5}


def adapter_socket_centre(dz=0.0):
    return ADAPTER["x"], (ADAPTER["y0"] + ADAPTER["y1"]) / 2, ADAPTER["d1"] + dz
