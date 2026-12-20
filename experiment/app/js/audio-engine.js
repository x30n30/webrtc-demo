/**
 * audio-engine.js — Three-mode Web Audio pipeline for the experiment.
 *
 * Mode A: Mono bypass.
 *   source → gainNode → AudioContext.destination
 *   Both channels equal; no panning; no convolution.
 *
 * Mode B: Per-speaker HRTF at measured bearing, live listener yaw.
 *   source → PannerNode(HRTF) → dryGain → destination
 *   Listener orientation updated from head tracker via setListenerYaw().
 *   Wet gain is zero (no reverb).
 *
 * Mode C: Mode B + convolution with loaded IR file.
 *   source → PannerNode(HRTF) → dryGain → destination
 *                             └→ ConvolverNode → wetGain → destination
 *
 * Usage:
 *   const eng = new AudioEngine({ mode: 'B' });
 *   await eng.init();
 *   await eng.loadIR('/assets/ir_40ms.wav', wetGain=0.05);
 *   const src = await eng.loadBuffer('/assets/audio/clip_A_utt_0.wav');
 *   eng.setSlot('L');
 *   eng.play(src);
 */

'use strict';

class AudioEngine {
  /**
   * @param {object} opts
   * @param {'A'|'B'|'C'} opts.mode   Rendering condition (hidden from participant)
   * @param {number} [opts.wetGain]   Wet/dry ratio for Mode C (0–0.15, default 0.05)
   */
  constructor({ mode = 'A', wetGain = 0.05 } = {}) {
    this._mode       = mode;
    this._wetGainVal = Math.max(0, Math.min(0.15, wetGain));
    this._ctx        = null;
    this._panner     = null;
    this._dryGain    = null;
    this._convolver  = null;
    this._wetGain    = null;
    this._currentSlot = 'C';
    // Azimuth (°, clockwise from front) and distance (m) per slot
    this._azimuths   = { L: 315, C: 0, R: 45 };
    this._distances  = { L: 0.5, C: 0.5, R: 0.5 };
    this._irBuffer   = null;
    this._bufferCache = {};   // url → AudioBuffer
  }

  get mode()         { return this._mode; }
  get isReady()      { return this._ctx !== null; }
  get sampleRate()   { return this._ctx ? this._ctx.sampleRate : 44100; }

  // ── Initialisation ────────────────────────────────────────────────────────

  async init() {
    if (this._ctx) await this.close();
    this._ctx = new AudioContext();

    if (this._mode !== 'A') {
      const panner = this._ctx.createPanner();
      panner.panningModel  = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance   = 1;
      panner.maxDistance   = 10000;
      panner.rolloffFactor = 1;
      this._panner = panner;

      const dryGain = this._ctx.createGain();
      dryGain.gain.value = this._mode === 'C' ? 1 - this._wetGainVal : 1.0;
      this._dryGain = dryGain;

      panner.connect(dryGain);
      dryGain.connect(this._ctx.destination);
    }

    if (this._mode === 'C') {
      const wetGain = this._ctx.createGain();
      wetGain.gain.value = this._wetGainVal;
      this._wetGain = wetGain;

      const convolver = this._ctx.createConvolver();
      if (this._irBuffer) convolver.buffer = this._irBuffer;
      this._convolver = convolver;

      this._panner.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(this._ctx.destination);
    }

    this._updatePosition();
  }

  /**
   * Load and decode an IR WAV file; configure the convolver for Mode C.
   * No-op in Mode A and B.
   */
  async loadIR(url) {
    if (this._mode !== 'C') return;
    const buffer = await this._fetchBuffer(url);
    this._irBuffer = buffer;
    if (this._convolver) this._convolver.buffer = buffer;
    this._verifyIR(buffer);
  }

  // ── Audio buffer loading ───────────────────────────────────────────────────

  /**
   * Fetch, decode, and cache an audio buffer.
   * @param {string} url
   * @returns {Promise<AudioBuffer>}
   */
  async loadBuffer(url) {
    if (!this._ctx) await this.init();
    if (this._bufferCache[url]) return this._bufferCache[url];
    const buf = await this._fetchBuffer(url);
    this._bufferCache[url] = buf;
    return buf;
  }

  async _fetchBuffer(url) {
    if (!this._ctx) await this.init();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`AudioEngine: fetch failed ${url} (${res.status})`);
    const arrayBuf = await res.arrayBuffer();
    return await this._ctx.decodeAudioData(arrayBuf);
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  /**
   * Create and wire a BufferSource node. Returns the source node.
   * Caller calls source.start() to begin playback.
   *
   * @param {AudioBuffer} buffer
   * @param {boolean}     loop
   * @param {function}    onended
   * @returns {AudioBufferSourceNode}
   */
  createSource(buffer, { loop = false, onended = null } = {}) {
    if (!this._ctx) throw new Error('AudioEngine: call init() first');
    const source = this._ctx.createBufferSource();
    source.buffer = buffer;
    source.loop   = loop;
    if (onended) source.onended = onended;

    if (this._mode === 'A') {
      // Equal both channels: mono source → destination directly
      source.connect(this._ctx.destination);
    } else {
      source.connect(this._panner);
    }
    return source;
  }

  /**
   * Convenience: load url, create source, start immediately.
   * Returns a Promise that resolves when playback ends.
   */
  playUrl(url, { loop = false } = {}) {
    return new Promise(async (resolve, reject) => {
      try {
        const buffer = await this.loadBuffer(url);
        const source = this.createSource(buffer, {
          loop,
          onended: () => resolve(),
        });
        source.start();
      } catch (e) {
        reject(e);
      }
    });
  }

  // ── Speaker positioning ───────────────────────────────────────────────────

  /**
   * Switch the active speaker slot.
   * @param {'L'|'C'|'R'} slot
   */
  setSlot(slot) {
    this._currentSlot = slot;
    this._updatePosition();
  }

  /**
   * Override geometry (screen bearings + physical distances).
   * @param {{ L: number, C: number, R: number }} bearings   Degrees clockwise from front
   * @param {{ L: number, C: number, R: number }} distances  Metres
   */
  setGeometry(bearings, distances) {
    for (const slot of ['L', 'C', 'R']) {
      if (bearings  && bearings[slot]  !== undefined) this._azimuths[slot]  = bearings[slot];
      if (distances && distances[slot] !== undefined) this._distances[slot] = distances[slot];
    }
    this._updatePosition();
  }

  /**
   * Update listener forward vector from head yaw (degrees, positive = right turn).
   * No-op in Mode A.
   * @param {number} yaw
   */
  setListenerYaw(yaw) {
    if (!this._ctx || this._mode === 'A') return;
    const rad = (yaw * Math.PI) / 180;
    this._ctx.listener.forwardX.value =  Math.sin(rad);
    this._ctx.listener.forwardY.value =  0;
    this._ctx.listener.forwardZ.value = -Math.cos(rad);
  }

  // ── Wet gain adjustment (Mode C only) ─────────────────────────────────────

  setWetGain(val) {
    this._wetGainVal = Math.max(0, Math.min(0.15, val));
    if (this._dryGain) this._dryGain.gain.value = 1 - this._wetGainVal;
    if (this._wetGain) this._wetGain.gain.value  = this._wetGainVal;
  }

  // ── Diagnostics ───────────────────────────────────────────────────────────

  /**
   * Verify IR energy, channels, and peak clipping.
   * @param {AudioBuffer} buffer
   */
  _verifyIR(buffer) {
    const issues = [];
    if (buffer.numberOfChannels < 1)
      issues.push('IR has no channels');
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const rms  = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
      if (peak >= 1.0)
        issues.push(`IR ch${ch}: clipping (peak=${peak.toFixed(3)})`);
      if (rms < 1e-6)
        issues.push(`IR ch${ch}: near-zero energy (rms=${rms.toExponential(2)})`);
    }
    if (issues.length)
      console.warn('[AudioEngine] IR issues:', issues.join('; '));
    else
      console.log('[AudioEngine] IR ok:', buffer.duration.toFixed(2) + 's',
                  buffer.sampleRate + 'Hz', buffer.numberOfChannels + 'ch');
  }

  // ── Teardown ───────────────────────────────────────────────────────────────

  async close() {
    if (this._ctx) {
      await this._ctx.close();
      this._ctx = null;
    }
    this._panner = this._dryGain = this._convolver = this._wetGain = null;
  }

  // ── Private ────────────────────────────────────────────────────────────────

  _updatePosition() {
    if (!this._panner || this._mode === 'A') return;
    const az   = this._azimuths[this._currentSlot]  || 0;
    const dist = this._distances[this._currentSlot] || 0.5;
    const rad = (az * Math.PI) / 180;
    this._panner.positionX.value =  dist * Math.sin(rad);
    this._panner.positionY.value =  0;
    this._panner.positionZ.value = -dist * Math.cos(rad);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AudioEngine };
}
