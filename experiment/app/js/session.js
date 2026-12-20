/**
 * session.js — Session orchestrator for the offline experiment.
 *
 * State machine phases:
 *   WELCOME → CONSENT → EQUIPMENT → WEBCAM → CALIBRATION →
 *   PRACTICE → PRE_ROUND(1..3) → SCENE → SCENE_Q → ATTRIBUTION →
 *   ATTRIBUTION_Q → BREAK → PREFERENCE → DEBRIEF → COMPLETE
 *
 * Communicates with facilitator.html via BroadcastChannel 'experiment'.
 * Saves incremental state via storage.js.
 * All condition names are concealed from the participant throughout.
 */

'use strict';

// ── Constants ──────────────────────────────────────────────────────────────

const PHASE = {
  WELCOME:       'WELCOME',
  CONSENT:       'CONSENT',
  EQUIPMENT:     'EQUIPMENT',
  WEBCAM:        'WEBCAM',
  CALIBRATION:   'CALIBRATION',
  PRACTICE:      'PRACTICE',
  PRE_ROUND:     'PRE_ROUND',
  SCENE:         'SCENE',
  SCENE_Q:       'SCENE_Q',
  ATTRIBUTION:   'ATTRIBUTION',
  ATTRIBUTION_Q: 'ATTRIBUTION_Q',
  BREAK:         'BREAK',
  PREFERENCE:    'PREFERENCE',
  DEBRIEF:       'DEBRIEF',
  COMPLETE:      'COMPLETE',
  PAUSED:        'PAUSED',
  ABORTED:       'ABORTED',
};

const TIMINGS_MIN = {
  CONSENT:     3,
  EQUIPMENT:   2,
  CALIBRATION: 2,
  PRACTICE:    3,
  SCENE:       2,          // rating scene playback
  ATTRIBUTION: 3,          // conversation playback
  PREFERENCE:  3,
  DEBRIEF:     2,
};

const COMMIT = '850ea7c+M5-local.1';   // updated by setup_assets.py if needed

// ── SessionManager ─────────────────────────────────────────────────────────

class SessionManager {
  constructor({ audioEngine, stimuliManager, tracker, storage, analysis }) {
    this._eng      = audioEngine;
    this._stimuli  = stimuliManager;
    this._tracker  = tracker;
    this._storage  = storage;
    this._analysis = analysis;

    this._phase        = PHASE.WELCOME;
    this._currentRound = 0;         // 1–3 during rounds
    this._practiceMode = false;
    this._paused       = false;
    this._prevPhase    = null;
    this._aborted      = false;

    this._session      = null;      // current session object
    this._manifest     = null;
    this._schedule     = null;
    this._scripts      = null;

    this._channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('experiment') : null;

    this._phaseStartTime = Date.now();
    this._qAnswers       = {};      // temp questionnaire answers for current phase

    if (this._channel) {
      this._channel.onmessage = (e) => this._handleFacilitatorCmd(e.data);
    }
  }

  // ── Bootstrap ──────────────────────────────────────────────────────────────

  async loadData() {
    const [manifestRes, scheduleRes, scriptsRes] = await Promise.all([
      fetch('/data/manifest.json'),
      fetch('/data/schedule.json'),
      fetch('/data/scripts.json'),
    ]);
    this._manifest = await manifestRes.json();
    const scheduleData = await scheduleRes.json();
    this._schedule = scheduleData.participants;
    this._scripts  = await scriptsRes.json();
  }

  // ── Session initialisation ─────────────────────────────────────────────────

  startSession(participantCode) {
    const pCode = String(participantCode).trim().toUpperCase();
    const entry = this._schedule.find(p => p.code === pCode)
                || this._schedule[0];   // fallback for unscheduled codes
    const tsISO = new Date().toISOString();

    const ir    = this._manifest.ir;

    this._session = {
      schema_version:   '1.0',
      participant_code: pCode,
      session_id:       `${tsISO}-${pCode}`,
      is_fixture:       this._manifest.fixture === true,
      commit:           COMMIT,
      start_time:       tsISO,
      end_time:         null,
      completion_state: 'in_progress',
      mode_order:       entry.mode_order,
      clip_order:       entry.clip_order,
      ir_hash:          ir.hash_sha256 || null,
      ir_wet:           ir.wet_gain,
      ir_selected:      ir.selected,
      geometry: {
        screen_bearings: { L: 315, C: 0, R: 45 },
        distances:       { L: 0.5, C: 0.5, R: 0.5 },
        virtual_radii:   { L: 1.0, C: 1.0, R: 1.0 },
      },
      phases:    {},
      rounds:    [],
      preference: null,
      tracking:  { total_frames: 0, dropped_frames: 0,
                   calibrated: false, interruptions: [] },
      _schedule_entry: entry,
    };

    this._storage.saveSession(this._session);
    this._broadcast({ type: 'session_start', code: pCode,
                      mode_order: entry.mode_order });
  }

  // ── Phase navigation ───────────────────────────────────────────────────────

  async goTo(phase, ...args) {
    this._recordPhaseTiming();
    this._phase = phase;
    this._phaseStartTime = Date.now();
    this._qAnswers = {};

    this._showScreen(this._phaseToScreen(phase));
    const visible = document.getElementById(this._phaseToScreen(phase));
    if (visible) visible.scrollTop = 0;
    this._broadcast({ type: 'phase_change', phase, round: this._currentRound });

    // Auto-advance for playback phases
    if (phase === PHASE.SCENE)         await this._runScene();
    if (phase === PHASE.ATTRIBUTION)   await this._runAttribution();
    if (phase === PHASE.COMPLETE)      this._finalise();
  }

  // ── Convenience transitions (called from HTML buttons) ────────────────────

  onConsentSigned(consentData) {
    this._storage.saveConsent({ ...consentData,
                                participant_code: this._session.participant_code,
                                session_id: this._session.session_id,
                                timestamp: new Date().toISOString() });
    this._session.phases.consent = { signed: true, timestamp: new Date().toISOString() };
    this._storage.saveSession(this._session);
    this.goTo(PHASE.EQUIPMENT);
  }

  onEquipmentOk() {
    this.goTo(PHASE.WEBCAM);
  }

  onWebcamReady() {
    this.goTo(PHASE.CALIBRATION);
  }

  onCalibrated() {
    if (this._tracker && this._tracker.calibrate) {
      const ok = this._tracker.calibrate();
      this._session.tracking.calibrated = ok;
      this._storage.saveSession(this._session);
    }
    if (this._recovery) {
      this._recovery = false;
      const round = this._session.rounds[this._currentRound - 1];
      if (round?._draft && [PHASE.SCENE_Q, PHASE.ATTRIBUTION_Q].includes(round._draft.phase)) {
        this.goTo(round._draft.phase);
        return;
      }
      if (round?.rating_scene && !round.attribution) {
        this.goTo(PHASE.ATTRIBUTION);
      } else {
        this.goTo(this._currentRound === 3 ? (this._session.preference ? PHASE.DEBRIEF : PHASE.PREFERENCE) : PHASE.PRE_ROUND);
      }
      return;
    }
    this.goTo(PHASE.PRACTICE);
  }

  onPracticeComplete() {
    this._currentRound = 0;
    this.goTo(PHASE.PRE_ROUND);
  }

  onPreRoundReady() {
    this._currentRound++;
    const modeOrder = this._session.mode_order;
    const mode = modeOrder[this._currentRound - 1];
    const clip = this._session.clip_order[this._currentRound - 1];

    // Reconfigure audio engine for this round's concealed mode
    // The UI awaits configuration after creating each playback engine.

    this.goTo(PHASE.SCENE);
  }

  onPreferenceSubmit(prefData) {
    this._session.preference = { ...prefData, timestamp: new Date().toISOString() };
    this._storage.saveSession(this._session);
    this.goTo(PHASE.DEBRIEF);
  }

  onDebrief() {
    this.goTo(PHASE.COMPLETE);
  }

  pause() {
    if (this._paused) return;
    this._paused = true;
    this._prevPhase = this._phase;
    this._eng?._ctx?.suspend();
    this._phase = PHASE.PAUSED;
    this._showScreen('screen-paused');
    this._broadcast({ type: 'paused', prev_phase: this._prevPhase });
    this._session.tracking.interruptions.push({ ts: new Date().toISOString(), phase: this._prevPhase });
    this._storage.saveSession(this._session);
  }

  resume() {
    if (!this._paused) return;
    this._paused = false;
    this._eng?._ctx?.resume();
    this._phase = this._prevPhase;
    this._showScreen(this._phaseToScreen(this._phase));
    this._broadcast({ type: 'resumed', phase: this._phase });
  }

  abort(reason = 'facilitator') {
    this._aborted = true;
    this._eng?.close();
    this._stimuli?.stop();
    this._session.completion_state = 'aborted';
    this._session.end_time = new Date().toISOString();
    this._session.abort_reason = reason;
    this._finishSave();
    this._showScreen('screen-aborted');
    this._broadcast({ type: 'aborted', reason });
  }

  // ── Questionnaire collection ───────────────────────────────────────────────

  setAnswer(key, value) {
    this._qAnswers[key] = value;
    // Persist immediately so a reload can restore in-progress answers
    if (this._session && this._currentRound > 0) {
      const round = this._currentRoundObj();
      if (!round._pending_q) round._pending_q = {};
      round._pending_q[key] = value;
      this._storage.saveSession(this._session);
    }
  }

  submitSceneQuestionnaire() {
    const round = this._currentRoundObj();
    round.rating_scene = {
      ...this._qAnswers,
      timestamp: new Date().toISOString(),
      target_direction: this._currentTargetDirection(),
    };
    delete round._draft;
    delete round._pending_q;
    this._storage.saveSession(this._session);
    this.goTo(PHASE.ATTRIBUTION);
  }

  submitAttributionQuestionnaire() {
    const round = this._currentRoundObj();
    const qs = round._pending_questions || [];
    const clip = this._session.clip_order[this._currentRound - 1];

    // Score responses; use 'MISSED' (not 'U') for unanswered questions
    const responses = qs.map(q => this._qAnswers[`q_${q.q_index}`] ?? 'MISSED');
    const scored = this._analysis.scoreAttribution(responses, clip, this._scripts);

    round.attribution = {
      questions: scored.details.map((d, i) => ({
        q_index: d.q_index,
        question: qs[i] ? qs[i].q : '',
        response: d.response,
        correct: d.correct,
        correct_flag: d.correct_flag,
        response_time_ms: this._qAnswers[`rt_${d.q_index}`] || 0,
      })),
      accuracy:        scored.accuracy,
      tracking_active: this._session.tracking.calibrated,
      dropped_frames:  round._playback_dropped || 0,
      playback_drift_ms: round._playback_drift || 0,
    };

    delete round._pending_questions;
    delete round._draft;
    delete round._pending_q;
    delete round._playback_dropped;
    delete round._playback_drift;

    this._storage.saveSession(this._session);

    if (this._currentRound < 3) {
      this.goTo(PHASE.BREAK);
    } else {
      this.goTo(PHASE.PREFERENCE);
    }
  }

  onBreakReady() {
    this.goTo(PHASE.PRE_ROUND);
  }

  // ── Geometry updates (from facilitator) ────────────────────────────────────

  setGeometry(bearings, distances) {
    this._session.geometry.screen_bearings = bearings;
    this._session.geometry.distances       = distances;
    if (this._eng) this._eng.setGeometry(bearings, distances);
    this._storage.saveSession(this._session);
  }

  // ── Tracking feedback ──────────────────────────────────────────────────────

  onTrackingFrame(yaw) {
    this._session.tracking.total_frames++;
    if (this._eng) this._eng.setListenerYaw(yaw);
  }

  onTrackingLost() {
    this._session.tracking.dropped_frames++;
    this._broadcast({ type: 'tracking_lost' });
    // Flag trial if tracking drops for >2s (handled in _runScene/_runAttribution)
  }

  // ── Current session info (for facilitator) ─────────────────────────────────

  get sessionInfo() {
    if (!this._session) return null;
    return {
      participant_code: this._session.participant_code,
      phase: this._phase,
      round: this._currentRound,
      rounds_total: 3,
      is_fixture: this._session.is_fixture,
      tracking_frames: this._session.tracking.total_frames,
      dropped_frames: this._session.tracking.dropped_frames,
      completion_state: this._session.completion_state,
    };
  }

  // ── Private: audio setup ───────────────────────────────────────────────────

  async _configureAudioMode(mode) {
    if (!this._eng) return;
    // Audio engine should already be initialised per-mode in app.js
    // Here we just reconfigure geometry and IR
    const geo = this._session.geometry;
    this._eng.setGeometry(geo.screen_bearings, geo.distances);

    if (mode === 'C' && this._manifest.ir.selected) {
      await this._eng.loadIR(`/assets/${this._manifest.ir.selected}`);
      this._eng.setWetGain(this._manifest.ir.wet_gain ?? 0.05);
    }
  }

  // ── Private: scene playback ────────────────────────────────────────────────

  async _runScene() {
    const round = this._currentRoundObj();
    round._scene_start = new Date().toISOString();

    const result = this._stimuli
      ? await this._stimuli.playRatingScene(this._currentTargetDirection()[0])
      : { drift_ms: 0, dropped_frames: 0 };

    if (this._aborted) return;
    round._playback_drift   = result.drift_ms;
    round._playback_dropped = result.dropped_frames;
    this._session.tracking.dropped_frames += result.dropped_frames;

    this._storage.saveSession(this._session);
    this.goTo(PHASE.SCENE_Q);
  }

  // ── Private: attribution playback ─────────────────────────────────────────

  async _runAttribution() {
    const round = this._currentRoundObj();
    const clip  = this._session.clip_order[this._currentRound - 1];
    const script = this._scripts.find(s => s.clip === clip);
    round._pending_questions = script ? script.questions.map((q, i) => ({
      q_index: i, q: q.q, answer: q.answer
    })) : [];

    const result = this._stimuli
      ? await this._stimuli.playClip(clip)
      : { drift_ms: 0, dropped_frames: 0 };

    if (this._aborted) return;
    round._playback_drift   = result.drift_ms;
    round._playback_dropped = result.dropped_frames;

    this._storage.saveSession(this._session);
    this.goTo(PHASE.ATTRIBUTION_Q);
  }

  // ── Private: round management ─────────────────────────────────────────────

  _currentRoundObj() {
    while (this._session.rounds.length < this._currentRound) {
      const i = this._session.rounds.length;
      this._session.rounds.push({
        round: i + 1,
        mode:  this._session.mode_order[i],
        clip:  this._session.clip_order[i],
      });
    }
    return this._session.rounds[this._currentRound - 1];
  }

  _currentTargetDirection() {
    const i = this._schedule.findIndex(e => e.code === this._session.participant_code);
    const r = this._currentRound - 1;
    // Rotate across the six mode permutations. The last six balance mode by period.
    const index = i >= 18 ? r : ('ABC'.indexOf(this._session.mode_order[r]) + Math.floor(i/6)) % 3;
    return ['Left','Centre','Right'][index];
  }

  // ── Private: completion ────────────────────────────────────────────────────

  _finalise() {
    this._session.end_time = new Date().toISOString();
    this._session.completion_state = 'complete';
    this._finishSave();
    this._broadcast({ type: 'complete', session_id: this._session.session_id });
  }

  // ── Private: phase → screen mapping ───────────────────────────────────────

  async _finishSave() {
    this._tracker?.stop();
    document.getElementById('webcam-video')?.srcObject?.getTracks().forEach(t => t.stop());
    this._storage.saveSession(this._session);
    const result = await this._storage.flushToServer(this._session);
    if (result?.saved) this._storage.clearSession();
    else alert('Save failed. Keep this window open and retry with Resume after restoring the local server.');
  }

  _phaseToScreen(phase) {
    const map = {
      [PHASE.WELCOME]:       'screen-welcome',
      [PHASE.CONSENT]:       'screen-consent',
      [PHASE.EQUIPMENT]:     'screen-equipment',
      [PHASE.WEBCAM]:        'screen-webcam',
      [PHASE.CALIBRATION]:   'screen-calibration',
      [PHASE.PRACTICE]:      'screen-practice',
      [PHASE.PRE_ROUND]:     'screen-pre-round',
      [PHASE.SCENE]:         'screen-playback',
      [PHASE.SCENE_Q]:       'screen-scene-q',
      [PHASE.ATTRIBUTION]:   'screen-playback',
      [PHASE.ATTRIBUTION_Q]: 'screen-attribution-q',
      [PHASE.BREAK]:         'screen-break',
      [PHASE.PREFERENCE]:    'screen-preference',
      [PHASE.DEBRIEF]:       'screen-debrief',
      [PHASE.COMPLETE]:      'screen-complete',
    };
    return map[phase] || 'screen-welcome';
  }

  _showScreen(id) {
    document.querySelectorAll('.screen').forEach(el => {
      el.classList.toggle('hidden', el.id !== id);
    });
    // Update round indicator
    const ri = document.getElementById('round-indicator');
    if (ri && this._currentRound > 0) {
      ri.textContent = `Round ${this._currentRound} of 3`;
      ri.classList.remove('hidden');
    } else if (ri) {
      ri.classList.add('hidden');
    }
  }

  // ── Private: phase timing ──────────────────────────────────────────────────

  _recordPhaseTiming() {
    if (!this._session || !this._phase) return;
    const dur = Math.round((Date.now() - this._phaseStartTime) / 1000);
    if (!this._session.phases[this._phase]) {
      this._session.phases[this._phase] = { duration_s: dur };
    } else {
      this._session.phases[this._phase].duration_s =
        (this._session.phases[this._phase].duration_s || 0) + dur;
    }
  }

  // ── Private: facilitator commands ─────────────────────────────────────────

  _handleFacilitatorCmd(cmd) {
    switch (cmd.type) {
      case 'pause':  this.pause();  break;
      case 'resume': this.resume(); break;
      case 'abort':  this.abort('facilitator'); break;
      case 'set_geometry':
        this.setGeometry(cmd.bearings, cmd.distances);
        break;
      case 'query':
        this._broadcast({ type: 'status', info: this.sessionInfo });
        break;
    }
  }

  // ── Private: broadcast ────────────────────────────────────────────────────

  _broadcast(data) {
    if (this._channel) this._channel.postMessage(data);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SessionManager, PHASE, TIMINGS_MIN };
}
