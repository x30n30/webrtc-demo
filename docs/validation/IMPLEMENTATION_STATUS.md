# Implementation Status

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Commit:** 63af56c (branch: experiment-validation)
**Date:** 2026-12-20

---

## Feature Completion

### WebRTC Signalling Server (Python)

| Feature | Status |
|---|---|
| Mesh protocol (welcome + peer IDs) | Complete |
| Up to 4 peers per room | Complete |
| Targeted offer/answer/ICE routing | Complete |
| Room list, peek, clear-room | Complete |
| Peer-left on disconnect | Complete |
| Signalling tests (10) | 10/10 pass |

### Client Application (`client/`)

| Feature | Status |
|---|---|
| P2P WebRTC video call | Complete |
| Spatial audio (HRTF PannerNode) | Complete |
| Head tracking (MediaPipe, mouse proxy) | Complete |
| YawEstimator (IOD distance correction) | Complete |
| yawToAzimuth — 1:1 mapping (audit fix) | Complete |
| Lobby (name, room, 4-peer cap) | Complete |
| Lobby capacity corrected to 4 (audit fix) | Complete |
| File player panel | Complete |
| Client tests (89) | 89/89 pass |

### Offline Experiment Platform (`experiment/`)

#### Server

| Feature | Status |
|---|---|
| Loopback HTTP (127.0.0.1:7373) | Complete |
| /api/save with atomic write, session hash | Complete |
| /api/list-exports | Complete |
| /api/load | Complete |
| Filename sanitisation (audit fix) | Complete |
| Consent record separation | Complete |

#### Participant App (`app/index.html`)

| Feature | Status |
|---|---|
| Phase state machine (15 phases) | Complete |
| Consent gate (all boxes required) | Complete |
| Equipment check | Complete |
| Offline MediaPipe FaceMesh bundle | Complete (face_mesh.js script tag added) |
| Webcam + calibration | Complete |
| Practice session (separate audio) | Complete |
| 3 rounds: scene playback + rating Q | Complete |
| 3 rounds: attribution clip + Q | Complete |
| Radios cleared on Q entry (audit fix) | Complete |
| Partial answer save to `_pending_q` | Complete |
| Missed answers recorded as MISSED | Complete |
| Crash recovery with partial answer restore | Complete |
| Preference questionnaire | Complete |
| Debrief + completion screen | Complete |
| BroadcastChannel → facilitator | Complete |
| Facilitator pause/resume/abort | Complete |
| Webcam guarded post-abort | Complete |
| Scheduled participant codes enforced | Complete |
| Incremental save (localStorage + server) | Complete |
| Final save with webcam/tracker teardown | Complete |

#### Audio Engine (`audio-engine.js`)

| Feature | Status |
|---|---|
| Mode A — mono bypass | Complete |
| Mode B — HRTF PannerNode | Complete |
| Mode C — HRTF + ConvolverNode (IR) | Complete |
| IR verification (peak, energy, channels) | Complete |
| Null convolver buffer fix (audit fix) | Complete |
| setWetGain `??` operator (audit fix) | Complete |
| setListenerYaw (from head tracker) | Complete |
| Stereo headphone check (audit fix) | Complete |

#### Head Tracking

| Feature | Status |
|---|---|
| yawToAzimuth 1:1 (audit fix) | Complete |
| Tracker assigned to session object | Complete |
| Tracker stopped on session end | Complete |

#### Stimuli Manager (`stimuli.js`)

| Feature | Status |
|---|---|
| Speaker canvas animation (3 slots) | Complete |
| playRatingScene() — 2 utterances | Complete |
| playPracticeScene() — separate audio | Complete |
| playClip() — 6 utterances per clip | Complete |
| Drift and dropped-frame tracking | Complete |
| turn animation before utterance | Complete (order fixed) |

#### Facilitator Dashboard (`facilitator.html`)

| Feature | Status |
|---|---|
| Session info display | Complete |
| Pause / Resume / Abort controls | Complete |
| Geometry editor | Complete |
| IR settings panel | Complete |
| Export list | Complete |
| CSV download (complete, non-fixture, dedup) | Complete (audit fix) |

#### Analysis (`analysis.js`)

| Feature | Status |
|---|---|
| scoreAttribution | Complete |
| exactSignTest (log-binomial PMF) | Complete |
| wilsonCI (95%) | Complete |
| pairedComparison (integer validation) | Complete (audit fix) |
| locationCounts | Complete |
| screenMatchRate | Complete |
| attributionByCondition | Complete |
| exportCSV (spec-correct quoting) | Complete |
| Analysis tests (37) | 37/37 pass |

#### Experiment Tests

| Suite | Count |
|---|---|
| analysis.test.js | 37/37 pass |
| session.test.js | 21/21 pass |
| e2e.test.js (Playwright) | 15/15 pass |
| audit_audio.py | PASS |
| audit_session.py | PASS |
| audit_session.py CHECK_RECOVERY=1 | PASS |

---

## docs/report Submodule Status

`docs/report` is tracked in the repository as a **gitlink** (commit
`5de4e52185b3b5d370f3fe72c410eb427247de74`) but has **no corresponding
`.gitmodules` entry**. Git cannot resolve the submodule URL and reports
it as `m docs/report` (modified submodule) in every `git status`.

**On-disk state:** `docs/report/` is a valid local Git repository containing:
- `main.tex` — LaTeX source for the AAU semester report
- `references.bib` — bibliography
- `chapters/` — 11 chapter source files (ch00–ch10)

**Resolution options:**
1. Add a `.gitmodules` entry if the report repo has a remote URL.
2. Remove the gitlink and track report source directly (if single-repo
   workflow is preferred).
3. Leave as-is; the source is accessible locally.

The local report source is **not included** in the validation branch to
avoid bloating the repository with LaTeX build artefacts. The source
tree at `docs/report/` on the development machine is preserved.

---

## Schedule and Audio Fixtures

| Asset | Status |
|---|---|
| 24-participant Latin-square schedule | Generated, `data/schedule.json` |
| 22 utterance WAV files (fixture tones) | Present, `[FIXTURE]` label |
| 2 practice scene WAVs (separate) | Present, `[FIXTURE]` label |
| ir_40ms.wav and ir_80ms.wav | Present |
| MediaPipe FaceMesh bundle | Present in `assets/mediapipe/` (not tracked) |
| manifest.json `fixture: true` | Set — replace before main sessions |
| manifest.json `ir.frozen: false` | Not frozen — freeze before main sessions |
