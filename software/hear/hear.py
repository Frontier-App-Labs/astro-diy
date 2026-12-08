"""Astro's one local speech model. 'q' checks for the configured name and 'c'
transcribes a complete request if the speech service is unavailable. Each request contains a
kind byte, a little-endian uint32 byte count, and 16 kHz mono signed 16-bit PCM.
Speech stays in memory. Each response is one JSON line.
"""
import json
import os
from pathlib import Path
import struct
import sys
import time

from vosk import KaldiRecognizer, Model, SetLogLevel

RATE = 16000
ASTRO_PHRASES = ("astro", "hey astro")
ASTRO_COMPETITORS = (
    "astra", "astros", "astrid", "castro", "maestro", "astronaut", "ashtray",
    "astronomy", "asteroid", "ask joe", "last row", "a stroke", "aster", "astral", "astronauts",
)
# A rejection can expose only a category defined above, never arbitrary speech.
# Prefer a complete multi-word competitor before any single-word prefix.
ASTRO_CONFUSERS = sorted(
    ((tuple(term.split()), term) for term in ASTRO_COMPETITORS),
    key=lambda item: len(item[0]), reverse=True,
)
HOME = Path(os.environ.get("ASTRO_HEAR_HOME", "~/.config/astro-diy/hear")).expanduser()


def vocabulary(model, phrase):
    words = phrase.lower().split()
    if not words or any(model.vosk_model_find_word(w) < 0 for w in words):
        # An unrestricted decoder can still produce phonetic spellings for the
        # bridge's existing matcher when a custom name is outside the lexicon.
        return None, set()
    name = words[-1]
    names = {name}
    terms = [phrase.lower(), name, f"hey {name}", f"okay {name}"]
    astro = " ".join(words) in ASTRO_PHRASES
    if astro:
        terms[0] = " ".join(words)
        # Give the decoder distinct destinations for similar names and ordinary speech.
        # A recognized competitor must never reach the bridge's fuzzy spelling matcher.
        terms.extend(term for w in ASTRO_COMPETITORS for term in (w, f"hey {w}"))
    terms = list(dict.fromkeys([*terms, "[unk]"]))
    if astro:
        # Vosk estimates its runtime grammar from phrase counts. Keep the name
        # competitive in a vocabulary that deliberately includes similar words.
        terms += ["astro", "hey astro", "okay astro"] * 20
    return json.dumps(terms), names


def decode(model, grammar, names, pcm, wake):
    constrained = wake and grammar is not None
    reader = KaldiRecognizer(model, RATE, grammar) if constrained else KaldiRecognizer(model, RATE)
    reader.SetWords(wake)
    parts = []
    for offset in range(0, len(pcm), RATE * 2):
        if reader.AcceptWaveform(pcm[offset:offset + RATE * 2]):
            parts.append(json.loads(reader.Result()))
    parts.append(json.loads(reader.FinalResult()))
    text = " ".join(part["text"] for part in parts if part.get("text"))
    result = {"text": text}
    if wake and not text:
        return {"text": "", "reason": "no-words"}
    if constrained:
        words = [word for part in parts for word in part.get("result", [])]
        # The first unrecognized words were addressed to someone else.
        # The bridge retains at most 400 ms before voice onset. A first
        # recognized word much later in the clip is a mention mid-sentence.
        if words and words[0]["word"] == "[unk]":
            return {"text": "", "reason": "leading-unknown"}
        if words and words[0]["start"] > 0.55:
            return {"text": "", "reason": "late-first-word"}
        if names == {"astro"} and json.loads(grammar)[0] in ASTRO_PHRASES:
            i = int(bool(words) and words[0]["word"] in ("hey", "okay"))
            if i >= len(words) or words[i]["word"] != "astro":
                rejected = {"text": "", "reason": "other-words"}
                for parts, category in ASTRO_CONFUSERS:
                    if tuple(w["word"] for w in words[i:i + len(parts)]) == parts:
                        rejected["confuser"] = category
                        break
                return rejected
        for i, word in enumerate(words):
            if word["word"] in names:
                if word["conf"] < 0.60:
                    return {"text": "", "reason": "low-confidence"}
                result["prefixEndMs"] = round(word["end"] * 1000)
                break
    return result


def main():
    SetLogLevel(-1)
    started = time.monotonic()
    # Legacy binary clients still see the ready message first unless they request progress.
    if os.environ.get("ASTRO_HEAR_REPORT_LOADING") == "1":
        print(json.dumps({"loadingModel": True}), flush=True)
    model = Model(str(HOME / "vosk-model-small-en-us-0.15"))
    grammar, names = vocabulary(model, os.environ.get("ASTRO_HEAR_PROMPT", "Hey Astro"))
    print(json.dumps({"ready": True, "loadMs": round((time.monotonic() - started) * 1000)}), flush=True)
    while header := sys.stdin.buffer.read(5):
        if len(header) != 5:
            break
        size, = struct.unpack("<I", header[1:])
        pcm = sys.stdin.buffer.read(size)
        if len(pcm) != size:
            break
        started = time.monotonic()
        try:
            result = decode(model, grammar, names, pcm, header[:1] == b"q")
        except Exception as error:
            result = {"error": "local decoding failed"}
        result["ms"] = round((time.monotonic() - started) * 1000)
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
