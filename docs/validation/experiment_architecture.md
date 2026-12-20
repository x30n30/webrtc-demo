# Experiment Architecture

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Date:** 2026-12-20

This document describes the design of the offline experiment platform
(`experiment/`) that implements the within-subjects listening study.

---

## Overview

The platform runs entirely on a single Windows machine with no external
network access during sessions. A Python HTTP server (`server.py`) serves
the participant app and stores data. A facilitator dashboard
(`facilitator.html`) runs in a second browser tab and communicates with the
participant app via the `BroadcastChannel` API.

```
┌─────────────────────────────────────────────────────────────┐
│  Development machine (127.0.0.1)                            │
│                                                             │
│  Python server :7373          Participant app               │
│  ┌────────────┐               ┌──────────────────────────┐  │
│  │ server.py  │◄──HTTP────────│ app/index.html           │  │
│  │  /api/save │               │  audio-engine.js         │  │
│  │  /api/list │               │  stimuli.js              │  │
│  │  /api/load │               │  session.js              │  │
│  └────────────┘               │  camera-head-tracker.js  │  │
│        │                      └──────────┬───────────────┘  │
│        │ exports/                         │ BroadcastChannel │
│        ▼                      ┌──────────▼───────────────┐  │
│  experiment/exports/          │ facilitator.html         │  │
│  P01_<hash>.json              │  pause/resume/abort      │  │
│  P01_<hash>.csv (consent)     │  geometry editor         │  │
│                               │  IR settings panel       │  │
│                               │  CSV export              │  │
│                               └──────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

---

## Study Design

**Design:** Within-subjects, 3 audio conditions × 3 scene rounds × 6
attribution questions = 54 responses per participant.

**Conditions:**

| Condition | Audio processing |
|---|---|
| A | Mono (dry, no HRTF) |
| B | HRTF spatialisation (PannerNode, 3D panning) |
| C | HRTF spatialisation + room IR convolution (ConvolverNode) |

**Counterbalancing:** A 24-participant Latin-square schedule is pre-generated
(`data/schedule.json`). Condition order and clip order are both balanced
across participants. Each participant is assigned a code (P01–P24).

---

## Phase State Machine

The participant app progresses through 15 named phases in order:

1. `CONSENT` — All checkboxes required; digital record saved.
2. `EQUIPMENT_CHECK` — Headphone lateralisation check (440 Hz L / 554 Hz R).
3. `WEBCAM_SETUP` — Requests camera permission.
4. `CALIBRATION` — Head-tracker IOD calibration.
5. `PRACTICE` — Full practice scene with separate audio (never reused).
6. `SCENE_ROUND_1` — First rating scene (mode from schedule).
7. `SCENE_Q_1` — Questionnaire after round 1 scene.
8. `ATTRIBUTION_ROUND_1` — Attribution clip playback.
9. `ATTRIBUTION_Q_1` — 6 attribution questions.
10. `SCENE_ROUND_2` — Second rating scene.
11. `SCENE_Q_2` — Questionnaire after round 2 scene.
12. `ATTRIBUTION_ROUND_2` — Attribution clip playback.
13. `ATTRIBUTION_Q_2` — 6 attribution questions.
14. `SCENE_ROUND_3` — Third rating scene.
15. `SCENE_Q_3` — Questionnaire after round 3 scene.
16. `ATTRIBUTION_ROUND_3` — Attribution clip playback.
17. `ATTRIBUTION_Q_3` — 6 attribution questions.
18. `PREFERENCE_Q` — Overall preference questionnaire.
19. `DEBRIEF` — Study explanation and completion screen.

---

## Audio Engine (`audio-engine.js`)

The audio engine wraps the Web Audio API and exposes a uniform interface
regardless of active mode:

```
AudioBuffer (stimulus WAV)
        │
        ▼
   AudioBufferSourceNode
        │
   ┌────┴───────────────────────────┐
   │ Mode A: GainNode → destination │  (mono, equal L+R)
   │                                │
   │ Mode B: PannerNode             │  (HRTF, azimuth from head tracker)
   │         → destination          │
   │                                │
   │ Mode C: PannerNode             │  (HRTF + IR reverb)
   │         → ConvolverNode        │
   │         → WetGainNode          │
   │         ┕ DryGainNode          │
   │         → destination          │
   └────────────────────────────────┘
```

**Head tracking** updates `setListenerYaw(degrees)` on the audio context
listener at the browser's `requestAnimationFrame` rate.

**`yawToAzimuth` mapping:** 1:1 — a 45° rightward head turn produces a 45°
azimuth change. The previous doubling formula was corrected in the audit patch.

---

## Head Tracking (`camera-head-tracker.js`)

1. `MediaPipe FaceMesh` runs offline from `assets/mediapipe/` (not fetched
   from CDN during sessions).
2. `landmarkToYaw(landmarks)` extracts the inter-ocular midpoint and nose-tip
   to estimate yaw from 2D landmarks:
   - Nose-right → positive yaw (rightward turn).
   - IOD normalisation corrects for distance variation.
3. `YawEstimator` smooths estimates and applies an IOD-based scale correction.
4. `CameraHeadTracker` wraps webcam acquisition, the FaceMesh model, and the
   estimator into a single start/stop interface.
5. The tracker is assigned to `session._tracker` and stopped on session end or
   on facilitator abort.

**Yaw sign:** Whether a rightward physical head turn produces a positive or
negative azimuth shift depends on whether the webcam delivers a mirrored
frame. This must be verified on the actual hardware setup before recruitment.

---

## Stimulus Manager (`stimuli.js`)

**Scene playback (`playRatingScene()`):**
- Plays 2 utterances from different spatial positions.
- Animates speaker canvas (highlight active position before each utterance).
- Used for rounds 1–3 only.

**Practice playback (`playPracticeScene()`):**
- Plays `PRACTICE_SCENE` utterances from `practice_scene_utt_*.wav`.
- These files are never reused in scored rounds.

**Attribution clips (`playClip()`):**
- Plays 6 utterances in a fixed spatial arrangement.
- Participant identifies which screen direction the voice came from.

---

## Session Management (`session.js`)

**Persistence:** All state is saved to `localStorage` on every answer
(`setAnswer()` → `saveSession()`). A server copy is written periodically and
on completion.

**Partial answer persistence:** `setAnswer()` also writes to
`round._pending_q`. On crash recovery, `_qAnswers` is restored from
`_pending_q`. Radio buttons are not automatically re-checked in the UI
(see OUTSTANDING_TASKS.md, item 2).

**Missed answers:** Attribution questions not answered within the time limit
are recorded as `'MISSED'` (previously `'U'`).

**Final save (`_finishSave()`):**
1. Stops head tracker.
2. Stops webcam tracks.
3. Writes final JSON to server.
4. Clears `localStorage` on success.
5. Alerts on failure.

---

## Data Storage (`server.py`)

**Export files:** Written to `experiment/exports/` with the naming pattern
`<sanitised_participant_code>_<sha256_session_id_prefix>.json`.

**Sanitisation:** Participant code is restricted to `[A-Za-z0-9_-]` and
truncated to 64 characters. Session ID is SHA-256 hashed.

**Atomic write:** Data is first written to a `.tmp` file, then atomically
renamed to the final path, preventing partial-write corruption.

**Consent separation:** Consent fields are saved to a separate
`<code>_consent.json` file (not included in the main CSV export).

---

## Three-Monitor Geometry

The experiment uses three physical monitors at fixed positions:

| Screen | Default bearing | Default distance |
|---|---|---|
| Left (L) | 315° | 0.5 m |
| Centre (C) | 0° | 0.5 m |
| Right (R) | 45° | 0.5 m |

Bearings and distances can be adjusted via the facilitator geometry editor
before each session. These values are used by the audio engine to set the
`PannerNode` position for each speaker slot.

---

## Four-Endpoint WebRTC Support (client/)

The WebRTC client (`client/`) supports up to 4 simultaneous peers in a mesh
topology. This is separate from the offline experiment platform and is not
used during experiment sessions. The signalling server (`server.py` in the
repository root) implements welcome messages, peer IDs, and targeted
offer/answer/ICE routing.

---

## Offline MediaPipe Bundle

MediaPipe FaceMesh is loaded from `experiment/assets/mediapipe/` during
sessions. The bundle is not tracked by Git due to its size (~6 MB). It is
populated by running `python experiment/setup_assets.py` once on the
experiment machine. The script downloads a known-good version from the npm
registry and verifies a SHA-256 checksum.

---

## Statistical Analysis (`analysis.js`)

| Function | Description |
|---|---|
| `scoreAttribution` | Counts correct attribution responses per condition |
| `exactSignTest` | Log-binomial PMF for exact sign test |
| `wilsonCI` | Wilson 95% confidence interval |
| `pairedComparison` | Validates paired integer 1–7 ratings |
| `locationCounts` | Distribution of perceived screen locations |
| `screenMatchRate` | Proportion of responses matching the stimulus screen |
| `attributionByCondition` | Per-condition attribution accuracy |
| `exportCSV` | Spec-correct RFC 4180 quoting |

The primary analysis uses an exact sign test across the N=24 participant
schedule.
