"""Tests use simulated recognizer output and never open an audio device or network."""
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

source = os.environ.get("ASTRO_TEST_DECODER", Path(__file__).with_name("hear.py"))
spec = importlib.util.spec_from_file_location("hearing", source)
h = importlib.util.module_from_spec(spec)
from types import ModuleType
import sys
mock_vosk = ModuleType("vosk")
mock_vosk.KaldiRecognizer = mock_vosk.Model = mock_vosk.SetLogLevel = Mock()
with patch.dict(sys.modules, {"vosk": mock_vosk}):
    spec.loader.exec_module(h)
def word(name, start, end, conf=1.0):
    return {"word":name, "start":start, "end":end, "conf":conf}
def simulate(phrase, items, wake=True):
    model=Mock()
    model.vosk_model_find_word.return_value=1
    grammar,names=h.vocabulary(model,phrase)
    with patch.object(h,"KaldiRecognizer") as make:
        r=make.return_value
        r.AcceptWaveform.return_value=False
        r.FinalResult.return_value=json.dumps({"text":" ".join(w["word"] for w in items),"result":items})
        result=h.decode(model,grammar,names,b"\x00\x00"*160,wake)
    return result,make.call_count
class AstroWake(unittest.TestCase):
    def test_bare_and_hey_names_preserve_the_exact_command_boundary(self):
        for phrase, items, ms in [
            ("Hey Astro",[word("astro",.31,.74),word("[unk]",.77,1.)],740),
            ("Hey Astro",[word("hey",.31,.52),word("astro",.55,.92)],920),
            ("Astro",[word("astro",.12,.64)],640)]:
            with self.subTest(phrase=phrase,items=items):
                out,count=simulate(phrase,items)
                self.assertEqual(out["prefixEndMs"],ms)
                self.assertEqual(out["text"]," ".join(w["word"] for w in items))
                self.assertEqual(count,1)
    def test_competitors_and_mentions_cannot_reach_the_fuzzy_matcher(self):
        for tokens in [("hey","astra"),("astros",),("astrid",),("castro",),
                       ("maestro",),("astronaut",),("castro","hey","astro")]:
            w=[word(t,.2+i*.18,.36+i*.18) for i,t in enumerate(tokens)]
            out,count=simulate("Hey Astro",w)
            self.assertEqual(out,{"text":"","reason":"other-words","confuser":tokens[1] if tokens[0] == "hey" else tokens[0]})
            self.assertEqual(count,1)
    def test_confuser_metadata_comes_only_from_the_fixed_vocabulary(self):
        for tokens, category in [
            (("hey","ask","joe","unrestricted","sentence"),"ask joe"),
            (("okay","a","stroke"),"a stroke"),
            (("last","row","please"),"last row"),
            (("ask","me","something"),None),
            (("hey","arbitrary","content","astra"),None),
            (("hey",),None),
        ]:
            out,_=simulate("Hey Astro",[word(t,.18+i*.15,.32+i*.15) for i,t in enumerate(tokens)])
            want={"text":"","reason":"other-words"}
            if category: want["confuser"]=category
            self.assertEqual(out,want)
    def test_low_confidence_and_late_names_stay_quiet(self):
        for w,reason in [([word("astro",.63,1.)],"late-first-word"),
                          ([word("[unk]",.25,.54),word("astro",.56,.93)],"leading-unknown"),
                          ([word("astro",.26,.74,.35)],"low-confidence")]:
            out,count=simulate("Hey Astro",w)
            self.assertEqual(out,{"text":"","reason":reason})
            self.assertEqual(count,1)
    def test_custom_name_and_dictation_keep_their_own_paths(self):
        out,_=simulate("Hey Marvin",[word("marv",.30,.64)])
        self.assertEqual(out,{"text":"marv"})
        out,_=simulate("Good Morning Astro",[word("good",.21,.39),word("morning",.40,.65),word("astro",.66,.95)])
        self.assertEqual(out,{"text":"good morning astro","prefixEndMs":950})
        out,_=simulate("Hey Astro",[word("astro",.90,1.2,.01)],wake=False)
        self.assertEqual(out,{"text":"astro"})
    def test_standalone_worker_default_and_custom_choice(self):
        for choice in (None,"Hey Robin"):
            env={} if choice is None else {"ASTRO_HEAR_PROMPT":choice}
            with patch.dict(os.environ,env,clear=True), patch.object(h,"Model"),patch.object(h,"SetLogLevel"),patch.object(h,"vocabulary", return_value=(None,set())) as vocab,patch.object(h.sys,"stdin") as stdin,patch.object(h.sys,"stdout",new_callable=io.StringIO):
                stdin.buffer=io.BytesIO(b"")
                h.main()
                self.assertEqual(vocab.call_args.args[1],choice or "Hey Astro")
if __name__=="__main__":unittest.main()
