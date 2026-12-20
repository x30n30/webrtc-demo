@echo off
title Spatial Audio Experiment
echo ============================================================
echo  Spatial Audio Experiment Server  (loopback only)
echo ============================================================
echo.

REM Check Python
python --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python not found. Install Python 3.11+ and try again.
    pause
    exit /b 1
)

REM Run one-time asset setup if mediapipe models are missing
if not exist "%~dp0app\assets\mediapipe\READY" (
    echo [setup] Downloading MediaPipe models (required once)...
    python "%~dp0setup_assets.py"
    if errorlevel 1 exit /b 1
    echo.
)

REM Launch server
echo Starting server on http://127.0.0.1:7373
echo.
echo  Participant view : http://127.0.0.1:7373
echo  Facilitator view : http://127.0.0.1:7373/facilitator.html
echo.
echo Press Ctrl+C to stop.
echo.
python "%~dp0server.py"
pause
