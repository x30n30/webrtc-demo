# Validation Report — Spatial Audio Experiment Platform

**Project:** AAU Semester 3 — Spatial Audio for Online Meetings
**Author:** Ģirts Rutkovskis
**Branch:** experiment-validation
**Base commit:** 63af56c8e86da37233fde390cedb7e73ba73fc5e
**Date:** 2026-12-20

---

## Purpose

This report documents the independent verification of the offline experiment
platform (Mission 4 + audit corrections) prior to participant recruitment.
All results reported here were produced by automated tests running on the
development machine; no human participant data were collected.

---

## Verification Summary

| Category | Method | Result |
|---|---|---|
| Unit tests — JS (client) | Jest 29 | 89 / 89 passed |
| Unit tests — JS (experiment) | Jest 29 | 58 / 58 passed |
| Unit tests — Python | pytest 9.0.2 | 71 / 71 passed |
| Playwright E2E | Playwright 1.66.1 | 15 / 15 passed |
| Audio pipeline | audit_audio.py (OfflineAudioContext) | PASS |
| Synthetic session P05 | audit_session.py | PASS |
| Synthetic session + recovery | audit_session.py CHECK_RECOVERY=1 | PASS |

**All automated verification steps passed. Zero failures. Zero skips.**

---

## Environment

| Component | Version |
|---|---|
| OS | Windows 10 Pro 10.0.19045 |
| Python | 3.12.10 |
| Node.js | 24.14.0 |
| npm | 11.9.0 |
| pytest | 9.0.2 |
| numpy | 2.3.2 |
| websockets | 16.0 |
| Playwright (JS) | 1.66.1 |
| Playwright (Python) | sync_api available |
| Chromium | headless via Playwright bundle |

---

## Test Suite Details

### Client Jest (89 tests in 7 files)

| File | Tests |
|---|---|
| spatial-audio.test.js | 24 |
| landmark-to-yaw.test.js | 14 |
| camera-head-tracker.test.js | 10 |
| webrtc.test.js | 15 |
| room-viz.test.js | 10 |
| spatial-viz.test.js | 10 |
| head-tracker.test.js | 6 |

Machine-readable results: `jest_client_results.json`

### Experiment Jest (58 tests in 2 files)

| File | Tests |
|---|---|
| analysis.test.js | 37 |
| session.test.js | 21 |

Machine-readable results: `jest_experiment_results.json`

### Python pytest (71 tests)

Covers: signalling server (10 tests), spatial audio math (9), mouse head proxy
and pygame viz (24), MediaPipe head tracker (10), WebRTC Python stack (18).

Machine-readable results: `pytest_results.xml` (JUnit XML)

### Playwright E2E (15 tests, `e2e.test.js`)

All 15 tests pass against a live server on port 7374. Tests cover:
server health, data file access, page rendering, schedule balance,
session start flow, gate buttons, questionnaire UI, API save/list/load,
facilitator broadcast, and export verification.

---

## Audio Pipeline Verification

Rendered via `OfflineAudioContext` (44.1 kHz, 2-channel, 0.5 s).
Input: 50 ms gated sinusoid at amplitude 0.2.

| Condition | Ch | RMS | Reverb tail > sample 9610 |
|---|---|---|---|
| A — mono | L | 0.07746 | 0 |
| A — mono | R | 0.07746 | 0 (equal: confirmed mono) |
| B — HRTF, slot L | L | 0.07591 | 0 |
| B — HRTF, slot L | R | 0.02915 | 0 (asymmetric: HRTF active) |
| C — HRTF+IR 40 ms | L | 0.07235 | 5.98e-05 (reverb confirmed) |
| C — HRTF+IR 80 ms | L | 0.07238 | 1.24e-04 (longer tail confirmed) |

These measurements use synthesised test signals. Physical loudness matching
and perceptual verification require human listening (see OUTSTANDING_TASKS.md).

---

## Synthetic Session Verification

### Standard run (audit_session.py)

- Participant P05, schedule: mode order ACB, clip order ACB.
- 3 rounds, 6 attribution questions each = 18 total responses.
- Mode C engine received ir_40ms.wav (0.04 s) for all 8 C-round utterances.
- 1 JSON export written, 1 CSV row produced (3 data rows with header).
- Zero external network requests. Zero page errors.
- Example export preserved in `synthetic_session_P05_example.json`.

### Recovery run (audit_session.py CHECK_RECOVERY=1)

- Session reloaded at the break after round 1.
- Original session ID preserved after reload: `Recovered original ID after first round`.
- Rounds 2 and 3 completed successfully.
- Same assertions passed as standard run.

---

## Patch Discrepancy Investigation (13 vs 15 files)

The `Spatial_Audio_Fixes.patch` contained 15 diff sections.
`git diff --stat HEAD` after applying reported 13 changed files.

**Explanation:**
- 15 sections = 12 existing tracked files + 3 new files (audit.config.js,
  audit_audio.py, audit_session.py).
- New untracked files (`??`) are excluded from `git diff --stat HEAD`.
- `docs/report` appeared as an additional entry (`| 0` changes) due to its
  pre-existing orphaned submodule state — it was not modified by the patch.
- Result: 12 modified + 1 submodule = 13 shown. All 3 new files were
  successfully created and are present in commit 63af56c.

**No files were lost or omitted.**

---

## Limitations (Automated Verification)

- Audio measurements use synthesised test signals, not speech.
- Spatial perception results require human participants with physical speakers.
- Head tracking was tested with simulated landmarks, not a physical webcam.
- Yaw sign (left-turn vs. right-turn camera orientation) is unverified on hardware.
- In-question reload recovery saves answers to `round._pending_q` but UI
  restoration of pre-selected radios has not been end-to-end tested.

See OUTSTANDING_TASKS.md for the complete list.
