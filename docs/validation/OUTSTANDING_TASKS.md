# Outstanding Tasks

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Date:** 2026-12-20

Tasks are classified as software-dependent (can be completed on a development
machine) or hardware-dependent (require physical equipment or participants).

---

## Software-Dependent Tasks

### High Priority (before recruitment)

1. **Yaw sign verification with physical webcam**
   The camera sign (whether a rightward head turn increases or decreases
   azimuth) depends on whether the webcam delivers a mirrored frame.
   The current implementation uses `landmarkToYaw` which treats nose-right
   in the frame as positive yaw. This must be verified on the actual
   hardware setup. If the sign is inverted, negate `yaw` before passing
   to `setListenerYaw`.

2. **In-question reload UI test**
   Partial answers are now saved to `round._pending_q` on every radio
   click. On recovery, `_qAnswers` is restored. However, the HTML radio
   buttons are not automatically re-checked from `_qAnswers` — the UI
   looks blank even though the data is preserved. The recovery path should
   re-tick saved radios and re-enable the submit button appropriately.

3. **Frozen-IR enforcement in facilitator.html**
   When `manifest.ir.frozen === true`, the IR selector and wet-gain input
   in the facilitator panel should be disabled. Currently there is no UI
   check for the `frozen` flag.

4. **Fixture → real recordings replacement**
   Set `manifest.json`:
   - `fixture: false`
   - `ir.frozen: true`
   - Verify `ir.hash_sha256` matches the production IR file.
   Replace all 22+2 WAV fixtures with consented recordings.
   Update `answer_keys` to match recorded speech.

5. **Publish `docs/report` as proper submodule or inline**
   Register the report source in `.gitmodules` with a remote URL, or
   remove the gitlink and track source directly.

6. **Test records in exports**
   The `experiment/exports/` directory contains test records from E2E
   and audit runs (`TEST_E2E_*`, `VERIFY_TEST_*`). Clean these before
   production use, or ensure the facilitator CSV export correctly
   excludes them (it currently filters on `is_fixture === false` and
   `completion_state === 'complete'`; test records have `is_fixture:true`
   so they are excluded from exports).

7. **pyttsx3 TTS audio generation**
   Install `pyttsx3` and re-run `generate_stimuli.py` to produce
   intelligible synthetic speech. Delete existing WAV files first to
   force regeneration. Verify the SAPI5 voices available on the target
   machine.

8. **Four-peer media session test**
   The signalling server supports 4 peers. A 4-client media call with
   independent stimulus windows and a shared audio clock has not been
   tested. This requires 4 browser tabs and hardware for simultaneous
   media.

9. **audit_audio.py and audit_session.py on Linux/macOS**
   The audit scripts were developed on Windows. The `--use-fake-device`
   Chromium flags are cross-platform but should be verified on the target
   OS before recruitment.

### Medium Priority

10. **Three-monitor geometry calibration**
    Screen bearings and distances default to L=315°, C=0°, R=45°,
    distances=0.5 m. These must be measured and set via the facilitator
    geometry editor before each session.

11. **Pilot both IRs before freezing**
    ir_40ms.wav is selected by default. Pilot test both 40 ms and 80 ms
    IRs with the actual speaker setup and select the preferred one before
    setting `ir.frozen: true`.

12. **Statistical power calculation**
    N=24 is set in the schedule. Confirm this provides adequate power for
    the planned exact sign test given the expected effect size.

---

## Hardware-Dependent Tasks

These tasks cannot be completed without physical equipment.

1. **Physical listening verification (Modes A, B, C)**
   Confirm that Mode A sounds mono, Mode B produces perceivable HRTF
   spatialisation, and Mode C adds perceivable room reverberation.
   Requires calibrated speakers at L/C/R positions and human listeners.

2. **Webcam yaw direction verification**
   Verify that turning the head right shifts audio right under Mode B/C.
   Requires webcam + speakers + listener.

3. **Speaker level matching**
   Measure SPL at the listening position for each speaker (L, C, R) and
   confirm they are within ±1 dB. The current synthesis uses equal amplitude;
   real recordings may differ.

4. **Headphone check with physical headphones**
   The headphone check plays 440 Hz left and 554 Hz right via stereo
   channel merger. Verify this produces the correct lateralisation on the
   target headphones before sessions.

5. **Full-session pilot with real speech**
   Run at least two complete pilot sessions with real recordings and a
   physical participant before main recruitment.

6. **Institutional ethics approval**
   Confirm ethics approval is in place before recruiting participants.

7. **Informed consent forms (physical copies)**
   Prepare and store signed physical consent forms in addition to the
   digital consent record saved by the app.

---

## Completed (reference)

- Audit patch applied (all 15 diff sections)
- yawToAzimuth doubling fixed (1:1 mapping)
- Partial answer persistence to `_pending_q`
- Missed-answer sentinel changed to 'MISSED'
- Recovery restores partial questionnaire answers
- Mode C null convolver buffer fixed
- Headphone check stereo routing fixed
- face_mesh.js script tag added
- Practice audio separated from round audio
- Lobby capacity corrected to 4
- Facilitator CSV export filtering
- server.py atomic write and sanitisation
- setup_assets.py MediaPipe tgz download
- test_signaling.py updated for mesh protocol
- All test suites passing (233 total assertions)
