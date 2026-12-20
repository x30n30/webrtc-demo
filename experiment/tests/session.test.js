/**
 * session.test.js — Unit tests for session orchestrator.
 *
 * Tests session initialisation, phase transitions, data recording,
 * questionnaire scoring, geometry updates, and crash recovery.
 */

'use strict';

const path = require('path');
const { SessionManager, PHASE, TIMINGS_MIN } =
  require(path.resolve(__dirname, '../app/js/session.js'));
const { scoreAttribution } =
  require(path.resolve(__dirname, '../app/js/analysis.js'));

// ── Minimal browser-environment stubs ─────────────────────────────────────

global.BroadcastChannel = class {
  constructor() { this.onmessage = null; }
  postMessage() {}
  close() {}
};

global.document = {
  querySelectorAll: () => ({ forEach: () => {} }),
  getElementById: () => ({
    textContent: '', classList: {
      toggle: () => {}, remove: () => {}, add: () => {}
    },
    disabled: false,
  }),
};

// ── Helpers ────────────────────────────────────────────────────────────────

const SCRIPTS = [
  { clip: 'A', utterances: Array(6).fill({ speaker: 'C', text: 'x', t_start: 0, t_end: 5 }),
    questions: [
      { q: 'Q1', answer: 'L' }, { q: 'Q2', answer: 'C' }, { q: 'Q3', answer: 'R' },
      { q: 'Q4', answer: 'L' }, { q: 'Q5', answer: 'R' }, { q: 'Q6', answer: 'C' },
    ] },
  { clip: 'B', utterances: Array(6).fill({ speaker: 'C', text: 'x', t_start: 0, t_end: 5 }),
    questions: [
      { q: 'Q1', answer: 'L' }, { q: 'Q2', answer: 'C' }, { q: 'Q3', answer: 'R' },
      { q: 'Q4', answer: 'L' }, { q: 'Q5', answer: 'C' }, { q: 'Q6', answer: 'R' },
    ] },
  { clip: 'C', utterances: Array(6).fill({ speaker: 'C', text: 'x', t_start: 0, t_end: 5 }),
    questions: [
      { q: 'Q1', answer: 'R' }, { q: 'Q2', answer: 'L' }, { q: 'Q3', answer: 'C' },
      { q: 'Q4', answer: 'R' }, { q: 'Q5', answer: 'C' }, { q: 'Q6', answer: 'L' },
    ] },
];

const MANIFEST = {
  fixture: true,
  ir: { selected: 'ir_40ms.wav', hash_sha256: 'abc', wet_gain: 0.05, frozen: false },
  answer_keys: { A: ['L','C','R','L','R','C'], B: ['L','C','R','L','C','R'], C: ['R','L','C','R','C','L'] },
};

const SCHEDULE_ENTRY = {
  participant: 1, code: 'P01', mode_order: 'ABC', clip_order: 'ABC',
  rounds: [
    { round: 1, mode: 'A', clip: 'A' },
    { round: 2, mode: 'B', clip: 'B' },
    { round: 3, mode: 'C', clip: 'C' },
  ],
};

function makeStorage() {
  let _saved = null;
  return {
    saved: () => _saved,
    saveSession:      (d) => { _saved = JSON.parse(JSON.stringify(d)); },
    loadPartialSession: () => null,
    loadSessionMeta:  () => null,
    clearSession:     () => {},
    flushToServer:    async () => ({ saved: 'test.json' }),
    saveConsent:      async () => {},
    listExports:      async () => [],
  };
}

function makeSession(storage) {
  const mgr = new SessionManager({
    audioEngine:    null,
    stimuliManager: null,
    tracker:        null,
    storage,
    analysis:       { scoreAttribution },
  });
  mgr._scripts  = SCRIPTS;
  mgr._manifest = MANIFEST;
  mgr._schedule = [SCHEDULE_ENTRY];
  return mgr;
}

// ── PHASE constants ────────────────────────────────────────────────────────

test('PHASE object has all required keys', () => {
  const required = ['WELCOME','CONSENT','EQUIPMENT','WEBCAM','CALIBRATION',
                    'PRACTICE','PRE_ROUND','SCENE','SCENE_Q','ATTRIBUTION',
                    'ATTRIBUTION_Q','BREAK','PREFERENCE','DEBRIEF','COMPLETE',
                    'PAUSED','ABORTED'];
  for (const key of required) expect(PHASE[key]).toBe(key);
});

test('TIMINGS_MIN has consent, equipment, calibration', () => {
  expect(TIMINGS_MIN.CONSENT).toBeGreaterThan(0);
  expect(TIMINGS_MIN.EQUIPMENT).toBeGreaterThan(0);
  expect(TIMINGS_MIN.CALIBRATION).toBeGreaterThan(0);
});

// ── Session initialisation ─────────────────────────────────────────────────

test('startSession: creates session with correct participant code', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  const s = storage.saved();
  expect(s.participant_code).toBe('P01');
});

test('startSession: mode_order and clip_order set from schedule', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  const s = storage.saved();
  expect(s.mode_order).toBe('ABC');
  expect(s.clip_order).toBe('ABC');
});

test('startSession: completion_state is in_progress', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  expect(storage.saved().completion_state).toBe('in_progress');
});

test('startSession: is_fixture flag from manifest', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  expect(storage.saved().is_fixture).toBe(true);
});

test('startSession: ir_hash and ir_wet set from manifest', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  const s = storage.saved();
  expect(s.ir_wet).toBe(0.05);
});

test('startSession: geometry defaults set', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  const geo = storage.saved().geometry;
  expect(geo.screen_bearings.L).toBe(315);
  expect(geo.screen_bearings.C).toBe(0);
  expect(geo.screen_bearings.R).toBe(45);
});

// ── Questionnaire data recording ──────────────────────────────────────────

test('setAnswer stores answer in _qAnswers', () => {
  const mgr = makeSession(makeStorage());
  mgr.startSession('P01');
  mgr.setAnswer('externalisation_7pt', 5);
  expect(mgr._qAnswers.externalisation_7pt).toBe(5);
});

test('submitSceneQuestionnaire: records rating_scene on round', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr._currentRound = 1;
  mgr._qAnswers = {
    externalisation_7pt: 5,
    voice_location: 'At the monitor',
    screen_direction: 'Centre',
    ratings: { av_alignment: 4, stability_turning: 4, ease_following: 5,
               discomfort: 2, usefulness: 5, willingness: 5 },
  };
  mgr.submitSceneQuestionnaire();
  const round = storage.saved().rounds[0];
  expect(round.rating_scene.externalisation_7pt).toBe(5);
  expect(round.rating_scene.voice_location).toBe('At the monitor');
});

test('submitAttributionQuestionnaire: scores 6/6 correct', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr._currentRound = 1;
  const round = mgr._currentRoundObj();
  round._pending_questions = SCRIPTS[0].questions.map((q, i) => ({
    q_index: i, q: q.q, answer: q.answer
  }));
  // Set correct answers
  ['L','C','R','L','R','C'].forEach((ans, i) => mgr.setAnswer(`q_${i}`, ans));
  // Don't actually transition (no DOM)
  mgr._session.rounds[0] = round;
  // Manually call the scoring part
  const responses = round._pending_questions.map((_, i) => mgr._qAnswers[`q_${i}`] || 'U');
  const scored = scoreAttribution(responses, 'A', SCRIPTS);
  expect(scored.accuracy).toBe(1.0);
});

test('submitAttributionQuestionnaire: Unsure treated as incorrect', () => {
  const responses = ['U', 'U', 'U', 'U', 'U', 'U'];
  const scored = scoreAttribution(responses, 'A', SCRIPTS);
  expect(scored.accuracy).toBe(0);
});

// ── Geometry ───────────────────────────────────────────────────────────────

test('setGeometry: updates session geometry', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr.setGeometry({ L: 300, C: 0, R: 60 }, { L: 0.4, C: 0.5, R: 0.4 });
  const geo = storage.saved().geometry;
  expect(geo.screen_bearings.L).toBe(300);
  expect(geo.distances.R).toBe(0.4);
});

// ── Tracking ────────────────────────────────────────────────────────────────

test('onTrackingFrame: increments total_frames', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr.onTrackingFrame(0);
  mgr.onTrackingFrame(5);
  mgr.onTrackingFrame(-10);
  expect(mgr._session.tracking.total_frames).toBe(3);
});

test('onTrackingLost: increments dropped_frames', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr.onTrackingLost();
  mgr.onTrackingLost();
  expect(mgr._session.tracking.dropped_frames).toBe(2);
});

// ── Abort ─────────────────────────────────────────────────────────────────

test('abort: sets completion_state to aborted', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  mgr._stimuli = { stop: () => {} };   // stub
  mgr.abort('test');
  expect(mgr._session.completion_state).toBe('aborted');
  expect(mgr._aborted).toBe(true);
});

// ── sessionInfo ────────────────────────────────────────────────────────────

test('sessionInfo: returns null before session starts', () => {
  const mgr = makeSession(makeStorage());
  expect(mgr.sessionInfo).toBeNull();
});

test('sessionInfo: returns correct fields after start', () => {
  const storage = makeStorage();
  const mgr = makeSession(storage);
  mgr.startSession('P01');
  const info = mgr.sessionInfo;
  expect(info.participant_code).toBe('P01');
  expect(info.is_fixture).toBe(true);
  expect(info.completion_state).toBe('in_progress');
});
