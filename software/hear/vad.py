"""Is someone talking right now?

Silero VAD (configured locally in the hearing directory)
judges each 32 ms of microphone sound. The bridge uses it to tell when you have finished saying something, so it can
send it sooner than a fixed wait on loudness alone, and without a fan or music keeping it waiting.

Runs as a child of the bridge (software/bridge/src/hear.mjs). Audio lives in memory only.

Protocol on stdin/stdout:
  in:  "r" (a new utterance: forget the last one), or "a" followed by 1024 bytes (512 samples of 16 kHz mono 16-bit)
  out: for each "a", one byte: the chance it is speech, 0 to 255
"""
import os
import sys

import numpy as np
import onnxruntime as ort

PATH = os.path.expanduser(os.environ.get("ASTRO_VAD_MODEL", "~/.config/astro-diy/hear/silero_vad.onnx"))
WINDOW, CONTEXT = 512, 64


def main():
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.log_severity_level = 4
    session = ort.InferenceSession(PATH, providers=["CPUExecutionProvider"], sess_options=opts)

    def fresh():
        return np.zeros((1, 1, 128), dtype=np.float32), np.zeros((1, 1, 128), dtype=np.float32), np.zeros(CONTEXT, dtype=np.float32)

    h, c, context = fresh()
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    stdout.write(b"R"); stdout.flush()   # ready
    while True:
        cmd = stdin.read(1)
        if not cmd:
            return
        if cmd == b"r":
            h, c, context = fresh()
            continue
        if cmd != b"a":
            continue
        raw = stdin.read(WINDOW * 2)
        if len(raw) < WINDOW * 2:
            return
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        x = np.concatenate([context, audio])[None, :]
        out, h, c = session.run(None, {"input": x, "h": h, "c": c})
        context = audio[-CONTEXT:]
        p = float(np.asarray(out).reshape(-1)[0])
        stdout.write(bytes([max(0, min(255, int(round(p * 255))))]))
        stdout.flush()


if __name__ == "__main__":
    main()
