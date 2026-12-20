"""
Generate speech-like audio fixtures for the offline experiment.

DEVELOPMENT FIXTURES — clearly marked in metadata and filenames.
Replace with consented recordings before main sessions.

Three distinguishable synthetic voices:
  L (low)  : 110 Hz fundamental, slow rate → Alex / Morgan / Reese
  C (mid)  : 165 Hz fundamental, normal rate → Sam / Taylor / Casey
  R (high) : 220 Hz fundamental, faster rate → Jordan / Drew / Quinn

Output files (experiment/app/assets/audio/):
  clip_A_utt_0.wav .. clip_A_utt_5.wav
  clip_B_utt_0.wav .. clip_B_utt_5.wav
  clip_C_utt_0.wav .. clip_C_utt_5.wav
  scene_rating_utt_0.wav   (stationary interval, center speaker)
  scene_rating_utt_1.wav   (continuing talker with gentle head-turn cue)

Requires: numpy (pip install numpy)
"""

import json
import os
import pathlib
import struct
import sys
import wave

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False
    print("[warn] numpy not available; using basic sine fallback")

HERE = pathlib.Path(__file__).parent
AUDIO_DIR = HERE / "app" / "assets" / "audio"
DATA_DIR  = HERE / "data"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

SAMPLE_RATE = 44100
FIXTURE_LABEL = "[FIXTURE]"

# Pitch (Hz) and rate multiplier per slot
VOICE_PARAMS = {
    "L": {"pitch": 110, "rate": 0.85},
    "C": {"pitch": 165, "rate": 1.00},
    "R": {"pitch": 220, "rate": 1.15},
}

RATING_SCENE_LINES = [
    {"slot": "C", "text": "Thank you for taking part in this study. "
                           "In each round you will listen to a short conversation. "
                           "Please focus on where the voices seem to come from.",
     "duration": 8.0},
    {"slot": "C", "text": "Notice how the voice changes as the speaker turns. "
                           "Does it still seem to come from the screen?",
     "duration": 6.0},
]


def _voiced_noise(n, pitch, rate, rng):
    """Generate speech-like voiced signal (harmonic + modulated noise)."""
    t = np.linspace(0, n / SAMPLE_RATE, n, endpoint=False)

    # Pitch with slight vibrato
    vibrato = 1 + 0.01 * np.sin(2 * np.pi * 5 * t)
    harmonics = np.zeros(n)
    for k in range(1, 9):
        amp = 1.0 / k
        harmonics += amp * np.sin(2 * np.pi * pitch * k * vibrato * t)
    harmonics /= np.max(np.abs(harmonics) + 1e-9)

    # Aspiration noise for consonants (broadband, low amplitude)
    noise = rng.standard_normal(n) * 0.15

    signal = harmonics + noise
    return signal


def _word_envelope(n, n_words, rate):
    """Create a natural amplitude envelope simulating word-level speech rhythm."""
    env = np.zeros(n)
    word_gap = int(SAMPLE_RATE * 0.12 / rate)
    word_len  = int(SAMPLE_RATE * 0.18 / rate)
    pos = int(SAMPLE_RATE * 0.05)
    for _ in range(n_words):
        if pos >= n:
            break
        end = min(pos + word_len, n)
        ramp_up   = min(int(SAMPLE_RATE * 0.015), end - pos)
        ramp_down = min(int(SAMPLE_RATE * 0.025), end - pos)
        env[pos:pos + ramp_up] = np.linspace(0, 1, ramp_up)
        plateau_start = pos + ramp_up
        plateau_end   = end - ramp_down
        if plateau_start < plateau_end:
            env[plateau_start:plateau_end] = 1.0
        env[end - ramp_down:end] = np.linspace(1, 0, ramp_down)
        pos = end + word_gap
    # Smooth envelope
    kernel_len = max(1, int(SAMPLE_RATE * 0.008))
    kernel = np.ones(kernel_len) / kernel_len
    env = np.convolve(env, kernel, "same")
    return np.clip(env, 0, 1)


def _fallback_tone(n, pitch):
    """Simple sine tone fallback when numpy is unavailable."""
    import math
    tone = []
    for i in range(n):
        t = i / SAMPLE_RATE
        env = min(1.0, min(t / 0.02, (n / SAMPLE_RATE - t) / 0.02))
        tone.append(int(0.5 * env * 32767 * math.sin(2 * math.pi * pitch * t)))
    return tone


def generate_utterance(text, slot, seed=42):
    """Return (samples_int16, sample_rate) for one utterance."""
    params = VOICE_PARAMS[slot]
    pitch  = params["pitch"]
    rate   = params["rate"]
    n_words = max(1, len(text.split()))
    # Duration: approximately 0.25s/word at normal rate, clamped to [1, 12]s
    duration = max(1.0, min(12.0, n_words * 0.28 / rate))
    n = int(duration * SAMPLE_RATE)

    if HAS_NUMPY:
        rng = np.random.default_rng(seed)
        signal = _voiced_noise(n, pitch, rate, rng)
        env    = _word_envelope(n, n_words, rate)
        signal = signal * env * 0.65
        samples = np.clip(signal * 32767, -32767, 32767).astype(np.int16)
        return samples.tobytes(), SAMPLE_RATE
    else:
        samples = _fallback_tone(n, pitch)
        return struct.pack(f"{len(samples)}h", *samples), SAMPLE_RATE


def write_wav(path, samples_bytes, sample_rate):
    with wave.open(str(path), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(samples_bytes)


def generate_clips():
    scripts_path = DATA_DIR / "scripts.json"
    if not scripts_path.exists():
        print(f"  [warn] {scripts_path} not found — run setup_assets.py first")
        return

    with open(scripts_path, encoding="utf-8") as f:
        scripts = json.load(f)

    for script in scripts:
        clip = script["clip"]
        for i, utt in enumerate(script["utterances"]):
            path = AUDIO_DIR / f"clip_{clip}_utt_{i}.wav"
            if path.exists():
                print(f"  [ok] {path.name} (exists)")
                continue
            seed = ord(clip) * 100 + i
            samples_bytes, sr = generate_utterance(utt["text"], utt["speaker"], seed=seed)
            write_wav(path, samples_bytes, sr)
            print(f"  [gen] {path.name}  slot={utt['speaker']}  "
                  f"text='{utt['text'][:40]}...'")


def generate_rating_scene():
    for i, line in enumerate(RATING_SCENE_LINES):
        path = AUDIO_DIR / f"scene_rating_utt_{i}.wav"
        if path.exists():
            print(f"  [ok] {path.name} (exists)")
            continue
        seed = 999 + i
        if HAS_NUMPY:
            n_words = max(1, len(line["text"].split()))
            duration = line["duration"]
            n = int(duration * SAMPLE_RATE)
            rng = np.random.default_rng(seed)
            params = VOICE_PARAMS[line["slot"]]
            signal = _voiced_noise(n, params["pitch"], params["rate"], rng)
            env    = _word_envelope(n, n_words, params["rate"])
            signal = signal * env * 0.65
            samples = np.clip(signal * 32767, -32767, 32767).astype(np.int16)
            write_wav(path, samples.tobytes(), SAMPLE_RATE)
        else:
            samples_bytes, sr = generate_utterance(line["text"], line["slot"], seed=seed)
            write_wav(path, samples_bytes, sr)
        print(f"  [gen] {path.name}  slot={line['slot']}")


def generate_headphone_check():
    """Generate L and R test tones for headphone orientation check."""
    for side, freq, pan in [("left", 440, "L"), ("right", 554, "R")]:
        path = AUDIO_DIR / f"headphone_check_{side}.wav"
        if path.exists():
            print(f"  [ok] {path.name} (exists)")
            continue
        if HAS_NUMPY:
            n = int(2.0 * SAMPLE_RATE)
            t = np.linspace(0, 2.0, n)
            env = np.concatenate([
                np.linspace(0, 1, int(0.05 * SAMPLE_RATE)),
                np.ones(n - int(0.15 * SAMPLE_RATE)),
                np.linspace(1, 0, int(0.1 * SAMPLE_RATE)),
            ])[:n]
            tone = np.sin(2 * np.pi * freq * t) * env * 0.6
            samples = np.clip(tone * 32767, -32767, 32767).astype(np.int16)
            write_wav(path, samples.tobytes(), SAMPLE_RATE)
        else:
            import math
            n = int(2.0 * SAMPLE_RATE)
            tone = []
            for i in range(n):
                tt = i / SAMPLE_RATE
                env = min(1.0, min(tt / 0.05, (2.0 - tt) / 0.1))
                tone.append(int(0.6 * env * 32767 * math.sin(2 * math.pi * freq * tt)))
            write_wav(path, struct.pack(f"{n}h", *tone), SAMPLE_RATE)
        print(f"  [gen] {path.name}  {freq} Hz  ({side})")


def write_manifest_update():
    """Record fixture audio info in data/manifest.json."""
    manifest_path = DATA_DIR / "manifest.json"
    if not manifest_path.exists():
        return
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)
    files = sorted(str(p.name) for p in AUDIO_DIR.glob("*.wav"))
    manifest["audio_fixtures"] = {
        "generated": True,
        "label": FIXTURE_LABEL,
        "files": files,
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)


def main():
    print(f"\n=== generate_stimuli.py  {FIXTURE_LABEL} ===\n")

    print("[1] Conversation clip utterances")
    generate_clips()

    print("\n[2] Rating scene")
    generate_rating_scene()

    print("\n[3] Headphone check tones")
    generate_headphone_check()

    print("\n[4] Updating manifest")
    write_manifest_update()

    wav_files = list(AUDIO_DIR.glob("*.wav"))
    print(f"\nGenerated {len(wav_files)} WAV files in {AUDIO_DIR}")
    print(f"All labelled {FIXTURE_LABEL} in manifest.json\n")


if __name__ == "__main__":
    main()
