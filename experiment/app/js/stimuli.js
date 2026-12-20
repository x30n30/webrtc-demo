/**
 * stimuli.js — Content delivery: speaker animations and audio playback.
 *
 * Manages:
 *  - Loading and sequencing utterance WAV files
 *  - Animated speaker panels (canvas-based neutral avatars)
 *  - Synchronised playback: animation activates when speaker talks
 *  - Drift measurement: compare expected vs actual utterance timing
 *  - Tracking of dropped frames and playback events
 */

'use strict';

const SLOT_LABELS = { L: 'Left',  C: 'Centre', R: 'Right' };
const SLOT_COLORS = { L: '#4a90d9', C: '#4aaa6f', R: '#c47a3a' };

// Rating scene utterances (used in every round; not heard during practice)
const RATING_SCENE = [
  { slot: 'C', url: '/assets/audio/scene_rating_utt_0.wav', duration: 8.0 },
  { slot: 'C', url: '/assets/audio/scene_rating_utt_1.wav', duration: 6.0 },
];

// Practice scene utterances — distinct files, different slots, never re-used in rounds
const PRACTICE_SCENE = [
  { slot: 'L', url: '/assets/audio/practice_scene_utt_0.wav', duration: 5.0 },
  { slot: 'C', url: '/assets/audio/practice_scene_utt_1.wav', duration: 4.0 },
];

class StimuliManager {
  /**
   * @param {AudioEngine} audioEngine
   * @param {{ L: HTMLCanvasElement, C: HTMLCanvasElement, R: HTMLCanvasElement }} canvases
   * @param {object[]} scripts   Conversation scripts array from /data/scripts.json
   */
  constructor(audioEngine, canvases, scripts) {
    this._eng      = audioEngine;
    this._canvases = canvases;   // { L, C, R }
    this._scripts  = scripts;
    this._active   = null;       // current slot being animated
    this._animId   = null;       // requestAnimationFrame id
    this._startT   = 0;
    this._drift    = 0;
    this._droppedFrames = 0;
    this._prevFrameT    = 0;
    this._stopped       = false;

    this._drawIdle();
  }

  // ── Rating scene ────────────────────────────────────────────────────────

  /**
   * Play the common rating scene (stationary then gentle-turn).
   * Resolves when complete.
   * @returns {Promise<{ drift_ms: number, dropped_frames: number }>}
   */
  async playRatingScene(target = 'C') {
    this._reset();
    this._startAnimLoop();

    for (const utt of RATING_SCENE) {
      if (this._stopped) break;
      this._setActive(target);
      if (utt === RATING_SCENE[1]) this._triggerTurnAnimation();
      const t0 = performance.now();
      await this._playUtterance(utt.url);
      const actual = performance.now() - t0;
      this._drift = Math.max(this._drift, Math.abs(actual - utt.duration * 1000));

      await this._pause(600);
    }

    this._setActive(null);
    this._stopAnimLoop();
    return { drift_ms: Math.round(this._drift), dropped_frames: this._droppedFrames };
  }

  // ── Practice scene ────────────────────────────────────────────────────────

  /**
   * Play the practice scene (distinct audio, never re-used in rounds).
   * @returns {Promise<{ drift_ms: number, dropped_frames: number }>}
   */
  async playPracticeScene() {
    this._reset();
    this._startAnimLoop();

    for (const utt of PRACTICE_SCENE) {
      if (this._stopped) break;
      this._setActive(utt.slot);
      const t0 = performance.now();
      await this._playUtterance(utt.url);
      const actual = performance.now() - t0;
      this._drift = Math.max(this._drift, Math.abs(actual - utt.duration * 1000));
      await this._pause(600);
    }

    this._setActive(null);
    this._stopAnimLoop();
    return { drift_ms: Math.round(this._drift), dropped_frames: this._droppedFrames };
  }

  // ── Attribution clip ──────────────────────────────────────────────────────

  /**
   * Play all 6 utterances of a conversation clip.
   * Returns timing data.
   */
  async playClip(clipLabel) {
    this._reset();
    const script = this._scripts.find(s => s.clip === clipLabel);
    if (!script) throw new Error(`Unknown clip: ${clipLabel}`);

    this._startAnimLoop();

    for (let i = 0; i < script.utterances.length; i++) {
      if (this._stopped) break;
      const utt = script.utterances[i];
      this._setActive(utt.speaker);
      const url = `/assets/audio/clip_${clipLabel}_utt_${i}.wav`;
      const tExpected = (utt.t_end - utt.t_start) * 1000;
      const t0 = performance.now();
      await this._playUtterance(url);
      const tActual = performance.now() - t0;
      this._drift = Math.max(this._drift, Math.abs(tActual - tExpected));
      this._setActive(null);
      // Natural gap between utterances (~1.5s)
      const gapMs = i < script.utterances.length - 1 ? 1500 : 0;
      if (gapMs > 0) await this._pause(gapMs);
    }

    this._setActive(null);
    this._stopAnimLoop();
    return { drift_ms: Math.round(this._drift), dropped_frames: this._droppedFrames };
  }

  // ── Headphone check tone ──────────────────────────────────────────────────

  async playHeadphoneCheck(side) {
    const url = `/assets/audio/headphone_check_${side}.wav`;
    await this._eng.playUrl(url);
  }

  // ── Stop ──────────────────────────────────────────────────────────────────

  stop() {
    this._stopped = true;
    this._stopAnimLoop();
    this._setActive(null);
  }

  // ── Speaker animation ─────────────────────────────────────────────────────

  _drawIdle() {
    for (const slot of ['L', 'C', 'R']) {
      const canvas = this._canvases[slot];
      if (!canvas) continue;
      this._drawSlot(canvas, slot, false, false);
    }
  }

  _drawSlot(canvas, slot, active, turning) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2;
    const r  = Math.min(w, h) * 0.32;

    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = active ? '#1a1a2e' : '#0f0f1a';
    ctx.fillRect(0, 0, w, h);

    // Speaker circle
    const col = SLOT_COLORS[slot];
    ctx.beginPath();
    ctx.arc(cx, cy - 5, r, 0, Math.PI * 2);
    ctx.fillStyle = active ? col : col + '55';
    ctx.fill();

    // Pulsing ring when active
    if (active) {
      const phase = (Date.now() % 1200) / 1200;
      const rr = r + 8 + 10 * Math.sin(phase * Math.PI * 2);
      ctx.beginPath();
      ctx.arc(cx, cy - 5, rr, 0, Math.PI * 2);
      ctx.strokeStyle = col + 'aa';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Turning head cue: rotate the face oval
    if (turning) {
      ctx.save();
      ctx.translate(cx, cy - 5);
      ctx.rotate(0.25);
      ctx.scale(1, 1.1);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff22';
      ctx.fill();
      ctx.restore();
    }

    // Screen label
    ctx.fillStyle = active ? '#ffffff' : '#888888';
    ctx.font = `bold ${Math.round(h * 0.11)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(SLOT_LABELS[slot], cx, h - Math.round(h * 0.1));
  }

  _startAnimLoop() {
    this._stopped  = false;
    this._prevFrameT = performance.now();
    const loop = (ts) => {
      if (this._stopped) return;
      // Dropped-frame detection: >100ms since last frame
      if (ts - this._prevFrameT > 100) this._droppedFrames++;
      this._prevFrameT = ts;
      for (const slot of ['L', 'C', 'R']) {
        const canvas = this._canvases[slot];
        if (canvas) this._drawSlot(canvas, slot, this._active === slot, this._turning);
      }
      this._animId = requestAnimationFrame(loop);
    };
    this._animId = requestAnimationFrame(loop);
  }

  _stopAnimLoop() {
    if (this._animId !== null) {
      cancelAnimationFrame(this._animId);
      this._animId = null;
    }
    this._drawIdle();
  }

  _setActive(slot) {
    if (typeof displayPanel !== 'undefined') displayPanel.paint(this, slot);
    this._active  = slot;
    this._turning = false;
    if (slot) this._eng.setSlot(slot);
  }

  _triggerTurnAnimation() {
    this._turning = true;
    setTimeout(() => { this._turning = false; }, 2000);
  }

  _reset() {
    this._drift         = 0;
    this._droppedFrames = 0;
    this._stopped       = false;
    this._prevFrameT    = performance.now();
  }

  _playUtterance(url) {
    if ((typeof app !== 'undefined' && app._manifest?.fixture)) {
      url = url.replace('/assets/audio/', '/assets/speech/');
    }
    return new Promise(async (resolve, reject) => {
      try {
        await this._eng.playUrl(url);
      } catch (e) {
        console.error('[stimuli] playback error:', e); alert('Playback failed. Stop this trial and check the audio files.'); return reject(e);
      }
      resolve();
    });
  }

  _pause(ms) {
    return new Promise(r => setTimeout(r, ms));
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { StimuliManager, RATING_SCENE, PRACTICE_SCENE };
}
