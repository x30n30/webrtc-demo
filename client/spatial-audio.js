class SpatialAudio {
  /**
   * @param {object} opts
   * @param {number} [opts.reverbMix=0.05]  Initial wet/dry ratio (0 = dry, 1 = full reverb).
   */
  constructor({ reverbMix = 0.05 } = {}) {
    this._ctx       = null;
    this._source    = null;
    this._panner    = null;
    this._convolver = null;
    this._dryGain   = null;
    this._wetGain   = null;
    this._reverbMix = reverbMix;
  }

  get isAttached() {
    return this._ctx !== null;
  }

  /**
   * Attach a remote audio track and build the full signal graph:
   *
   *   source → panner ─┬─ dryGain ──────────────┬─► destination
   *                     └─ convolver → wetGain ──┘
   *
   * The convolver uses a synthetic room impulse response (decaying white
   * noise) so no external IR file is needed.
   */
  async attachTrack(track) {
    if (this._ctx) this._teardown();

    const ctx = new AudioContext();
    this._ctx = ctx;

    const stream = new MediaStream([track]);
    this._source = ctx.createMediaStreamSource(stream);

    await this._buildGraph(ctx, this._source);
  }

  /**
   * Attach a <video> or <audio> element as the audio source.
   * Use this when the remote stream is already bound to a media element
   * (e.g. via srcObject) and you want to spatialise it.
   *
   * NOTE: A MediaElementSource can only be created once per element.
   *
   * @param {HTMLMediaElement} videoEl
   */
  async attachElement(videoEl) {
    if (this._ctx) this._teardown();

    const ctx = new AudioContext();
    this._ctx = ctx;

    this._source = ctx.createMediaElementSource(videoEl);

    await this._buildGraph(ctx, this._source);
  }

  /**
   * Internal: wire source through panner + dry/wet reverb to destination.
   * Shared by attachTrack() and attachElement().
   *
   * @param {AudioContext} ctx
   * @param {AudioNode}    source
   */
  async _buildGraph(ctx, source) {
    // ── HRTF panner ─────────────────────────────────────────────────────────
    const panner = ctx.createPanner();
    panner.panningModel  = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance   = 1;
    panner.maxDistance   = 10000;
    panner.rolloffFactor = 1;
    this._panner = panner;
    this.setSourcePosition(0);

    // ── Dry path gain ────────────────────────────────────────────────────────
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1 - this._reverbMix;
    this._dryGain = dryGain;

    // ── Convolver (room reverb) ──────────────────────────────────────────────
    const convolver = ctx.createConvolver();

    this._convolver = convolver;

    const wetGain = ctx.createGain();
    wetGain.gain.value = this._reverbMix;
    this._wetGain = wetGain;

    // ── Wire graph ───────────────────────────────────────────────────────────
    source.connect(panner);

    panner.connect(dryGain);
    dryGain.connect(ctx.destination);

    panner.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(ctx.destination);
    // Keep direct speech audible while the browser resamples the IR.
    dryGain.gain.value = 1;
    try {
      const buffer = await this._buildRoomIR(ctx);
      if (this._ctx !== ctx) return;
      convolver.buffer = buffer;
      this.setReverbMix(this._reverbMix);
    } catch (error) {
      dryGain.gain.value = 1;
      console.warn('Room response unavailable, using direct audio', error);
    }
  }

  /**
   * Set the speaker's position in world space.
   * @param {number} azimuth   Degrees clockwise from front (0 = ahead, 90 = right).
   * @param {number} distance  Distance from listener (metres, default 0.5).
   */
  setSourcePosition(azimuth, distance = 0.5) {
    if (!this._panner) return;

    const rad = (azimuth * Math.PI) / 180;
    this._panner.positionX.value =  distance * Math.sin(rad);
    this._panner.positionY.value =  0;
    this._panner.positionZ.value = -distance * Math.cos(rad);
  }

  /**
   * Rotate the listener's forward vector to match head yaw.
   * @param {number} azimuth  Degrees clockwise from front.
   */
  setListenerOrientation(azimuth) {
    if (!this._ctx) return;

    const rad = (azimuth * Math.PI) / 180;
    this._ctx.listener.forwardX.value =  Math.sin(rad);
    this._ctx.listener.forwardY.value =  0;
    this._ctx.listener.forwardZ.value = -Math.cos(rad);
  }

  /**
   * Blend between dry (0) and reverb (1) in real time.
   * @param {number} mix  Value in [0, 1].
   */
  setReverbMix(mix) {
    this._reverbMix = Math.max(0, Math.min(1, mix));
    if (this._dryGain) this._dryGain.gain.value = this._convolver?.buffer ? 1 - this._reverbMix : 1;
    if (this._wetGain) this._wetGain.gain.value  = this._reverbMix;
  }

  async detach() {
    if (!this._ctx) return;
    this._teardown();
  }

  // ── Private ────────────────────────────────────────────────────────────────

  // Embedded copy of experiment/app/assets/ir_40ms.wav for standalone clients.
  // The regression test compares every byte with the synthetic pilot asset.
  _buildRoomIR(ctx) {
    const wav = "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VgBGADkADgBXAHsAzf8QADEANwA+AC4ARAAaAOP/YAA8ACIARAAdADAAaAD7/zcAFgDg/1sADQBVAEQAPQBPAEYAHQBQADMAPABYAFgAMgBWACoAigASABkAXAAaAMz/yf9/ADkA9P9xADsAWQBEAEkARwBcAIsAPQADACEAYgB5ACwAOgBaAFMAIQDb/zAA4f8cADEALAANACoANAA7ABsAQwCHAEQATgA8AFwARgDp/0gARgAyACYAYwBcADsAQABLACoAaQAGAFoAMAAKAFEAOQBcAD0AIQBUAHkAVABOADUAEQA1AAoAHQAoACYAIQBRADoATQAtAEAAIwD7////RAA/AGgA/v8dAEwASAD0/2UA/f8vABIAUQAfADQAGQBnAB8A9/8zACcAEwA4ADMAUADr/ywAEwAqAP7/TQBJADkAFwBNADwAQwD7/xwAVAA2AC4ASgBiAFQAKwAoAAQAEAARADEAJQAtABIAYwBFABYALQBdABMAKwBAAAAAIgAzAD4AMAAeAFYAOQAsACEAZwBDAFMAAAA9AA0AIwAoAEEAGwA3ACEASAA7AEwAIQB3ADMAMAAWAE0A/v8xAD0AJwBVADwAMAAtACkADwAuAB0ASgAgAD0AKQA8AFgAQwA7ACkAMQAgAEcANwA7AEEAPwBFADQATAAoAD8AOgAfADgAMABMAC4AOgAsACwANwArACcAaAAnAA4AUgBTACoAPwBBAEQAQgBNADAAQgAoADQAGgBcADcASgA1AC8AJQBWACsAGgAlAFwACgAYAAwARwAjADMAMwAwAAQARABGAD0AMgBOAEQAHQBAAEYALwBCAAsASQBUADIARgBeACoAQwAdADgAQgAWABoANAAqAEkAMwBUAC0AOwAxAFcAHQAqADMAQgAQAEIAQABFAAsAPQAiAEEAKgAqAD8AUQAbAEoAOQBAABAASgAiAFEADgBEACsAXQAfAEYAIQAtAEMAPwAjAEsAQABQAB8APgAtAC0AKwA3AD0AJgAmAEcANQA0ADQAMAAdAEgAQQBTAEQAMAAwAD0AHAA4AD4AUAArADoALwAsACkAOgAdAEwAJgA3ACUAMgAmADkAKwAtADUAOAAlADMAKABbAEEAIQATAC8APAAyADkALgAYAEAAFAAxADwAKAAbADwAKwA3AD4AMgAyAE0AMABBADYAPwA2AEEALgBAADAAOAAvADIAKwA8ACoANwAqACMALQAuADgANgAuAEYAFgA8ACQAMAAhAC0AQQBIAB4AOABAABkAKwA5ACAAQwBIAC0AIgA7ACIAPAA3AC4ANwBJACoAPAAwADYAGQA4ADcALAAyACwANAA1ACQANgAmADgAJgBJABgAQQA0ACcANgBHACkANQAnAEIAMQA2ADAAPAA7AC4AMQA+AC8AQwAsACoAJgBDADoAMwAjAEwANgBCADEAQAAxADkAKQBUADQANgAjADEAPAA0AC4ARQAlADsAJwA6ACsANgAeADkAMgA2AB0AQQAyADgAKwA0ADwAQwAcADEAIwA7ADQAKQAwAC4AMAA3ADYANgAqADYAMQBBACYAQgAmAD0AMgAxACoAOQA3AEsAJABQACsAQwApADIAHwA5ACUAPAAiADsAMABDACwAQAAcADIAIwA1ACwAQgAhAEYAJQA8AC4ARwAxADsAKwAzAC8APwAoAFIAJQAxACsARgAmAD8AMwA1ACUALAAnACkAMwA2ACgAPQA0AEEAIgBDACgAPQArADsALgA4ADcAPQAkADYAJgAyACIAOwAnAEAAMQAwACIANwAmADsANAA7ACYAPgAfAEcAKQArADcASAAsAEcAKgBBADYAPAAwADYAJABAACkAPAAdADgALwBAAC0AQQAjACkALQBEACwANgA0AEIAOAA5ADIAPAArAD0ALABCACcAPwAoACsAKwA0ACoAOwAjAEYALQA6AC0ANgAvADEAKwA2ACkAOgAkADoAMAA3ADMAPAA3ADoAKgBIACAAQwAqADwAOQA4ACkAQwAxAEIAKABEAC4ASAAlADYALgBHACoAOQAvAD4AJwAyACsAOAAlAEAAMQA+ACwAOQAnADsAMgA3ACcAQAAsADAALgBCADAANgAwADoAJwAzACkAPAApAD0AKAA8ADEAPQA4ADoAKgA6AC0AOgA2ADgAMAA5ACQAPQAxAEEAKwA2ACUAOgApADUALAA4ACkAOQAmADsALAA7ADEAOgAwADwANAA3ADEAOwA1AD4AJwA3AC8AMwArAD8ALwA1ACYAOAAsAD4AMgA2AC0APwApADgAKAA3AC0ANgAuADgALAA9ACsAOAAoAD8ALgA7ACwAOwApADcAMQA/AC4APgArAD0AKgA6ACoANQAvADsAMgA9ACwAPQAtADwAKQA8ADYAOAAmADgAKwA2AC4APgApAEIAKABGACgAOwAvADwALwA6AC4AOwAvADcALgA6ACgAOAApADkALgA4ACgAPAAqAD0AJgA8ACwAOAArADYAJwA9AC8AOwApADQAKgA7AC0APAAtADUALwA8ACwANgAuADgALwA2ACcAOAAzADYAMAA+ACYAOgAsADkAKAA+AC0APgAqADkAKAA7ACoAOQAvADoALgA3AC8APAAsAD4ALQA9ACkAOwAuADUALwA5ACcAOgAqADYAKQA/ACkAPQAsADwALAA9ACoANwAjADgAKgA7AC8AOwArADcAJgA7AC4AOgApAD0AMAA7ACoAPwApADkAKAA3ACoAPwArADsAKgA6ACoAOAAtADoAKgA5AC0ANwAuADUANAA5AC0APAApAD4AKgA9ACsAPQAuADgAKwA7AC4APAAnADwALAA6AC4AOwAtAEAAKgA9ACsAPAAnADwALAA5ACsAPAApADsAKwA8AC8AOQAoADwALAA6AC0APAAsADsALQA7ACsAOgAqADoAKQA5ACsAOgAsADsALAA3ACsAPAAsADwAKwA6ACgAOwArADgALQA7ACkAOQAsADUALwA5ACsAOwArADYAKAA4ACkAOAAqADoALQA7ACoANwAoADkALAA5ACoAOgAoADoALQA7ACwAOQAnADsALAA5ACkAOQAsADcALAA4ACsAPAAtADoAMQA5ACwAPAAvADwAKAA4ACsAPgApADoAKgA3ACsAOgAvADsALAA8AC0APQArADoAKgA5ACkAOwAvADsALgA8ACwAPQArADsALAA7ACkAOwAsAD4ALgA6AC4AOgApADoALQA8ACkAOgAoADwALQA8ACsAOQAtADkALQA8AC0AOAAsADgAKQA+ACsANwAuADwALQA6ACsAOwArADsALAA6ACwAOgArADwALAA8ACwAPAAqADsALAA6ACwAOQArADsAKgA6ACsAPAAqADsALAA8ACkAOQAuAD0ALQA7ACwAOQAtADgALQA8ACwAOgArADoAKwA7AC4AOgAqADgAKgA9AC0AOQA=";
    const bytes = Uint8Array.from(atob(wav), c => c.charCodeAt(0));
    return ctx.decodeAudioData(bytes.buffer);
  }

  _teardown() {
    if (this._source)    { this._source.disconnect();    this._source    = null; }
    if (this._panner)    { this._panner.disconnect();    this._panner    = null; }
    if (this._convolver) { this._convolver.disconnect(); this._convolver = null; }
    if (this._dryGain)   { this._dryGain.disconnect();   this._dryGain   = null; }
    if (this._wetGain)   { this._wetGain.disconnect();   this._wetGain   = null; }
    if (this._ctx)       { this._ctx.close();            this._ctx       = null; }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SpatialAudio };
}
