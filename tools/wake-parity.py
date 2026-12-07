#!/usr/bin/env python3
"""Scores of openWakeWord itself (Python, onnxruntime) for Helm's wake word test streams, so the
Rust pipeline (src-tauri/src/nova_wake.rs) can be checked against it on the same audio.

Writes parity.json next to the models: {"<a.wav+b.wav+...>": [one score per 80 ms], ...}. A stream
is the fixture WAVs of its name, one after the other. The Rust test `the_scores_match_openwakeword`
reads it (and skips without it). The models are not in the repo, so neither is the file.

Usage (any Python with openwakeword, onnxruntime and numpy; from the repo root):
  python -I tools/wake-parity.py [models folder] [fixtures folder]
Defaults: src-tauri/tests/fixtures/wake/models and src-tauri/tests/fixtures/wake.
"""
import json
import os
import sys
import wave

import numpy as np
from openwakeword.model import Model

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "src-tauri", "tests", "fixtures", "wake", "models")
WAVS = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "src-tauri", "tests", "fixtures", "wake")
STREAMS = [
    "speech.wav+hey-nova-1.wav+speech.wav+hey-nova-2.wav+hey-jarvis.wav+speech.wav",
    "hey-nova-2.wav+hey-nova-1.wav+speech.wav",
]
CHUNK = 1280


def read(name):
    with wave.open(os.path.join(WAVS, name), "rb") as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2), name
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")


out = {}
for stream in STREAMS:
    audio = np.concatenate([read(n) for n in stream.split("+")])
    model = Model(
        wakeword_models=[os.path.join(MODELS, "hey_nova.onnx")],
        inference_framework="onnx",
        melspec_model_path=os.path.join(MODELS, "melspectrogram.onnx"),
        embedding_model_path=os.path.join(MODELS, "embedding_model.onnx"),
    )
    name = next(iter(model.models))
    scores = [float(model.predict(audio[i:i + CHUNK])[name]) for i in range(0, len(audio) - CHUNK + 1, CHUNK)]
    out[stream] = [round(s, 6) for s in scores]
    print(f"{stream}: {len(scores)} chunks, peak {max(scores):.3f}")

with open(os.path.join(MODELS, "parity.json"), "w", encoding="utf-8") as f:
    json.dump(out, f)
print("wrote", os.path.join(MODELS, "parity.json"))
