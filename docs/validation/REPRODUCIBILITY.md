# Reproducibility Instructions

**Project:** AAU S3 — Spatial Audio for Online Meetings
**Branch:** experiment-validation
**Date:** 2026-12-20

This document describes how to reproduce every automated verification step
from a clean checkout on a Windows 10 machine.

---

## Prerequisites

| Tool | Tested version | Install |
|---|---|---|
| Git | 2.x | https://git-scm.com |
| Node.js | 24.14.0 | https://nodejs.org |
| Python | 3.12.10 | https://python.org |
| Chromium | via Playwright bundle | installed by npx playwright install |

---

## Step 1 — Clone and checkout

```sh
git clone https://github.com/x30n30/webrtc-demo.git
cd webrtc-demo
git checkout experiment-validation
```

---

## Step 2 — Install Node dependencies

### Client

```sh
cd client
npm install
cd ..
```

### Experiment

```sh
cd experiment
npm install
cd ..
```

---

## Step 3 — Install Python dependencies

```sh
pip install websockets pytest pytest-asyncio pytest-timeout numpy
```

For MediaPipe head-tracker tests:

```sh
pip install mediapipe opencv-python
```

For Playwright Python audit scripts:

```sh
pip install playwright
python -m playwright install chromium
```

---

## Step 4 — Install Playwright Chromium (JS)

```sh
cd experiment
npx playwright install chromium
cd ..
```

---

## Step 5 — Generate synthetic stimulus WAVs (optional)

The repository ships with pre-generated fixture WAVs. To regenerate:

```sh
cd experiment
python generate_stimuli.py
cd ..
```

To use `pyttsx3` TTS instead of sine-tone fixtures, install it first:

```sh
pip install pyttsx3
```

then delete existing WAVs and re-run `generate_stimuli.py`.

---

## Step 6 — Run client Jest tests

```sh
cd client
npx jest --json --outputFile=jest_results.json
cd ..
```

Expected: **89 / 89 passed**.

---

## Step 7 — Run experiment Jest tests

```sh
cd experiment
npx jest --testPathPattern="analysis|session" --json --outputFile=tests/jest_results.json
cd ..
```

Expected: **58 / 58 passed** (37 analysis + 21 session).

---

## Step 8 — Run Python tests

```sh
pytest tests/ experiment/tests/ --junit-xml=pytest_results.xml --timeout=4
```

Expected: **71 / 71 passed**.

---

## Step 9 — Run Playwright E2E tests

Start the experiment server on port 7374:

```sh
cd experiment
python server.py --port 7374 &
EXPERIMENT_URL=http://127.0.0.1:7374 npx playwright test experiment/tests/e2e.test.js
```

On Windows use two separate terminals (server in one, test in the other).

Expected: **15 / 15 passed**.

---

## Step 10 — Run audio pipeline audit

```sh
python experiment/tests/audit_audio.py
```

Expected output: `PASS` with six RMS/reverb-tail rows.

---

## Step 11 — Run synthetic session audit

Standard run:

```sh
python experiment/tests/audit_session.py
```

Recovery run:

```sh
CHECK_RECOVERY=1 python experiment/tests/audit_session.py
```

Both expected to print `PASS`.

---

## Offline MediaPipe bundle

The `assets/mediapipe/` directory is not tracked by Git (large binary).
To populate it without internet access on the experiment machine, run:

```sh
cd experiment
python setup_assets.py
cd ..
```

The script downloads the MediaPipe FaceMesh bundle from the npm registry
(~6 MB) and verifies a SHA-256 checksum. Use `--skip-mediapipe` to skip
the download if the bundle is already present.

---

## Notes on cross-platform execution

- All tests were developed and verified on Windows 10 Pro 10.0.19045.
- The `--use-fake-device` Chromium flags used by the audit scripts are
  cross-platform but have not been verified on Linux or macOS.
- The `audit_audio.py` script requires Playwright Chromium and uses an
  `OfflineAudioContext`, which does not require real audio hardware.
