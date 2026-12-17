"""Speak a text file with Kokoro-82M (Apache-2.0 code and weights) and write a WAV.

    python3 kokoro_tts.py <text_file> <out.wav> <voice> <speed>

Set-up: a Python 3.10+ environment with `pip install kokoro soundfile`. The voice's first
letter picks the language (a = American English, b = British English). Used by
`tour-overlay voice --engine kokoro`; set TOUR_PYTHON to the interpreter of that environment.
"""
import sys

import numpy as np
import soundfile as sf
from kokoro import KPipeline

text_file, out, voice, speed = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
with open(text_file, encoding="utf-8") as f:
    text = f.read()
pipeline = KPipeline(lang_code=voice[0])
audio = np.concatenate([chunk[2] for chunk in pipeline(text, voice=voice, speed=speed)])
sf.write(out, audio, 24000, format="WAV")
