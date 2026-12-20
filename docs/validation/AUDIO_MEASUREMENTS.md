# Audio Pipeline Measurements

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Date:** 2026-12-20
**Script:** `experiment/tests/audit_audio.py`

All measurements were produced by rendering a synthesised test signal through
the Web Audio API in a headless Chromium browser via Playwright.
No physical audio hardware, human listeners, or speech recordings were used.

---

## Test Signal

- Type: gated sinusoid (440 Hz)
- Amplitude: 0.2
- Duration: 50 ms on, silence thereafter
- Context: `OfflineAudioContext`, 44 100 Hz, 2-channel, 0.5 s (22 050 samples)

---

## Conditions Tested

| Label | Audio mode | IR file | Panner azimuth |
|---|---|---|---|
| A | Mono bypass | — | — |
| B_L | HRTF PannerNode | — | 315° (slot L) |
| C_40 | HRTF + ConvolverNode | ir_40ms.wav | 315° (slot L) |
| C_80 | HRTF + ConvolverNode | ir_80ms.wav | 315° (slot L) |

---

## Results

| Condition | Ch | RMS (full) | Reverb tail > sample 9610 | Expected |
|---|---|---|---|---|
| A — mono | L | 0.07746 | 0 | Equal L/R, no tail |
| A — mono | R | 0.07746 | 0 | Equal L/R, no tail ✓ |
| B — HRTF, slot L | L | 0.07591 | 0 | Asymmetric, no tail |
| B — HRTF, slot L | R | 0.02915 | 0 | L > R (source left) ✓ |
| C — HRTF+IR 40 ms | L | 0.07235 | 5.98e-05 | Reverb tail present |
| C — HRTF+IR 80 ms | L | 0.07238 | 1.24e-04 | Longer tail than 40 ms ✓ |

Sample 9610 corresponds to approximately 218 ms after the start of the
context (9610 / 44100 ≈ 0.218 s), which is well past the 50 ms signal
gate. Any energy beyond this point is attributable to the IR convolution.

---

## Interpretation

**Mode A (mono):** L and R channels are equal (Δ = 0.000). The mono bypass
routes both ears identically. No reverb tail is present.

**Mode B (HRTF):** L channel RMS (0.076) is substantially greater than R
(0.029) for a source placed at 315° (left). This confirms that the
`PannerNode` HRTF model is active and producing ear asymmetry consistent
with a left-side source.

**Mode C (HRTF + IR):** Both IRs produce a non-zero reverb tail beyond the
signal gate. The 80 ms IR (tail = 1.24e-04) has a larger tail energy than
the 40 ms IR (tail = 5.98e-05), consistent with longer reverberation time.
The null convolver buffer fix (audit patch) was required for this condition
to function; before the fix, Mode C fell back to dry output.

---

## Limitations

- Measurements use a synthesised sinusoid, not speech.
- Spatial perception (whether the HRTF produces a convincing externalised
  image) requires physical speakers and human listeners — see
  OUTSTANDING_TASKS.md, Hardware-Dependent Task 1.
- Speaker level matching and head-tracking direction verification are
  hardware tasks not covered here.
- The `setWetGain ??` operator fix and the `ir.frozen` guard are
  behavioural changes; their perceptual consequences require a pilot session
  to assess.

---

## IR Files

| File | Duration | Channels | Sample rate |
|---|---|---|---|
| ir_40ms.wav | 0.04 s (1 764 samples @ 44 100 Hz) | 2 | 44 100 Hz |
| ir_80ms.wav | 0.08 s (3 528 samples @ 44 100 Hz) | 2 | 44 100 Hz |

Both files pass the IR verification checks in `audio-engine.js`:
peak amplitude > 0, total energy > 0, channel count = 2.
