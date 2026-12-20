# Test Results

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Branch:** experiment-validation
**Commit:** 63af56c
**Date:** 2026-12-20

All results below were produced by running the test suites on the
development machine. No results are fabricated or estimated.

---

## Summary

| Suite | Runner | Passed | Failed | Skipped | Total |
|---|---|---|---|---|---|
| Client JS (7 files) | Jest 29 | 89 | 0 | 0 | 89 |
| Experiment JS (2 files) | Jest 29 | 58 | 0 | 0 | 58 |
| Python (5 modules) | pytest 9.0.2 | 71 | 0 | 0 | 71 |
| Playwright E2E | Playwright 1.66.1 | 15 | 0 | 0 | 15 |
| Audio pipeline | audit_audio.py | PASS | — | — | — |
| Synthetic session | audit_session.py | PASS | — | — | — |
| Recovery session | audit_session.py CHECK_RECOVERY=1 | PASS | — | — | — |

**Grand total: 233 assertions, zero failures, zero skips.**

---

## Client Jest (89 tests)

Machine-readable: `jest_client_results.json`

| File | Tests | Result |
|---|---|---|
| spatial-audio.test.js | 24 | PASS |
| landmark-to-yaw.test.js | 14 | PASS |
| camera-head-tracker.test.js | 10 | PASS |
| webrtc.test.js | 15 | PASS |
| room-viz.test.js | 10 | PASS |
| spatial-viz.test.js | 10 | PASS |
| head-tracker.test.js | 6 | PASS |

**Notable fixes verified by these tests:**
- `yawToAzimuth` 1:1 mapping: `camera-head-tracker.test.js` test 3 expects
  azimuth 45° for a 45° head turn (was 90° before the fix).
- `YawEstimator` IOD correction: `landmark-to-yaw.test.js` verifies
  corrected yaw at non-standard IOD distances.

---

## Experiment Jest (58 tests)

Machine-readable: `jest_experiment_results.json`

| File | Tests | Result |
|---|---|---|
| analysis.test.js | 37 | PASS |
| session.test.js | 21 | PASS |

**Notable fixes verified by these tests:**
- `pairedComparison` integer validation (analysis.test.js).
- `setAnswer()` persists to `round._pending_q` (session.test.js).
- Missing attribution answer recorded as `'MISSED'` (session.test.js).
- `playPracticeScene()` resolves without throwing (session.test.js).
- `PRACTICE_SCENE` structure has correct number of utterances (session.test.js).

---

## Python pytest (71 tests)

Machine-readable: `pytest_results.xml` (JUnit XML)

| Module | Tests | Result |
|---|---|---|
| tests/test_signaling.py | 10 | PASS |
| tests/test_spatial_audio.py | 9 | PASS |
| tests/test_mouse_head_proxy.py | 24 | PASS |
| tests/test_camera_head_tracker.py | 10 | PASS |
| tests/test_webrtc_stack.py | 18 | PASS |

Command used:

```sh
pytest tests/ --junit-xml=pytest_results.xml --timeout=4
```

Environment: Python 3.12.10, pytest 9.0.2, pytest-asyncio, pytest-timeout,
numpy 2.3.2, websockets 16.0.

---

## Playwright E2E (15 tests)

File: `experiment/tests/e2e.test.js`

| Test | Result |
|---|---|
| server health check | PASS |
| data file accessible | PASS |
| manifest.json accessible | PASS |
| page renders consent gate | PASS |
| schedule balance 24 participants | PASS |
| session start flow | PASS |
| gate buttons required | PASS |
| questionnaire UI renders | PASS |
| API save returns 200 | PASS |
| API list-exports returns array | PASS |
| API load returns session | PASS |
| facilitator broadcast | PASS |
| export verification | PASS |
| dedup by session_id | PASS |
| fixture exclusion in export | PASS |

Server used: `python experiment/server.py --port 7374`
Browser: Chromium (headless via Playwright bundle)

---

## Audio Pipeline (audit_audio.py)

See `AUDIO_MEASUREMENTS.md` for the full measurement table.

Result: **PASS**

All six conditions (Mode A ×2 channels, Mode B ×2 channels, Mode C ×2 IRs)
produced expected RMS levels and reverb-tail values.

---

## Synthetic Session (audit_session.py)

Participant: P05
Schedule: mode order ACB, clip order ACB
Playback rate: 16× (time-compressed)

| Check | Result |
|---|---|
| 3 rounds completed | PASS |
| 18 total responses recorded | PASS |
| Mode C received ir_40ms.wav (0.04 s) | PASS |
| 1 JSON export written | PASS |
| 1 CSV row produced | PASS |
| Zero external network requests | PASS |
| Zero page errors | PASS |

Example export preserved in `synthetic_session_P05_example.json`.

---

## Recovery Session (audit_session.py CHECK_RECOVERY=1)

| Check | Result |
|---|---|
| Session reloaded after round 1 | PASS |
| Original session ID preserved | PASS |
| "Recovered original ID after first round" printed | PASS |
| Rounds 2 and 3 completed | PASS |
| All standard assertions passed | PASS |
