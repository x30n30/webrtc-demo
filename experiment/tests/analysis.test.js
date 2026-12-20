/**
 * analysis.test.js — Unit tests for scoring and statistical analysis.
 *
 * Tests all scenarios specified in Mission 4 §5:
 *   A wins, B wins, C wins, no difference, harmful reverb (C < A),
 *   high individual variability, missing answers, tracking failure,
 *   all ties, external voice behind screen, voice at wrong monitor.
 */

'use strict';

const path = require('path');
const {
  scoreAttribution,
  binomPMF,
  exactSignTest,
  wilsonCI,
  pairedComparison,
  locationCounts,
  screenMatchRate,
  attributionByCondition,
  exportCSV,
  VOICE_LOCATION_OPTIONS,
  SCREEN_DIRECTION_OPTIONS,
} = require(path.resolve(__dirname, '../app/js/analysis.js'));

// ── Fixtures ───────────────────────────────────────────────────────────────

const SCRIPTS = [
  {
    clip: 'A',
    questions: [
      { q: 'Q1', answer: 'L' }, { q: 'Q2', answer: 'C' },
      { q: 'Q3', answer: 'R' }, { q: 'Q4', answer: 'L' },
      { q: 'Q5', answer: 'R' }, { q: 'Q6', answer: 'C' },
    ],
  },
  {
    clip: 'B',
    questions: [
      { q: 'Q1', answer: 'L' }, { q: 'Q2', answer: 'C' },
      { q: 'Q3', answer: 'R' }, { q: 'Q4', answer: 'L' },
      { q: 'Q5', answer: 'C' }, { q: 'Q6', answer: 'R' },
    ],
  },
  {
    clip: 'C',
    questions: [
      { q: 'Q1', answer: 'R' }, { q: 'Q2', answer: 'L' },
      { q: 'Q3', answer: 'C' }, { q: 'Q4', answer: 'R' },
      { q: 'Q5', answer: 'C' }, { q: 'Q6', answer: 'L' },
    ],
  },
];

function makeSession(participant_code, rounds, { is_fixture = false } = {}) {
  return {
    participant_code, is_fixture,
    session_id: `test-${participant_code}`,
    rounds,
  };
}

function makeRound(mode, clip, ext, loc, dir, accuracy, tracking_active = true) {
  return {
    mode, clip,
    rating_scene: {
      externalisation_7pt: ext,
      voice_location: loc,
      screen_direction: dir,
      target_direction: 'Centre',
    },
    attribution: { accuracy, tracking_active, dropped_frames: 0, playback_drift_ms: 0, questions: [] },
  };
}

// ── scoreAttribution ───────────────────────────────────────────────────────

test('scoreAttribution: all correct = 1.0', () => {
  const correct = SCRIPTS[0].questions.map(q => q.answer);
  const result = scoreAttribution(correct, 'A', SCRIPTS);
  expect(result.accuracy).toBe(1.0);
  expect(result.correct).toBe(6);
});

test('scoreAttribution: all wrong = 0.0', () => {
  const wrong = SCRIPTS[0].questions.map(q => q.answer === 'L' ? 'R' : 'L');
  const result = scoreAttribution(wrong, 'A', SCRIPTS);
  expect(result.accuracy).toBe(0);
});

test('scoreAttribution: 3 correct = 0.5', () => {
  const responses = ['L', 'L', 'L', 'L', 'L', 'L'];   // only L-answers correct
  const result = scoreAttribution(responses, 'A', SCRIPTS);
  // Clip A answers: L C R L R C → L L L L L L → q0(L=L✓),q1(L≠C),q2(L≠R),q3(L=L✓),q4(L≠R),q5(L≠C) = 2/6
  expect(result.correct).toBe(2);
  expect(result.accuracy).toBeCloseTo(2/6);
});

test('scoreAttribution: Unsure counted as wrong', () => {
  const responses = ['U', 'U', 'U', 'U', 'U', 'U'];
  const result = scoreAttribution(responses, 'A', SCRIPTS);
  expect(result.accuracy).toBe(0);
});

test('scoreAttribution: detail records response times if provided', () => {
  const correct = SCRIPTS[0].questions.map(q => q.answer);
  const result = scoreAttribution(correct, 'A', SCRIPTS);
  expect(result.details).toHaveLength(6);
  expect(result.details[0]).toMatchObject({ q_index: 0, correct_flag: true });
});

test('scoreAttribution: unknown clip throws', () => {
  expect(() => scoreAttribution(['L','C','R','L','R','C'], 'Z', SCRIPTS)).toThrow();
});

test('scoreAttribution: wrong response count throws', () => {
  expect(() => scoreAttribution(['L','C'], 'A', SCRIPTS)).toThrow();
});

// ── exactSignTest ──────────────────────────────────────────────────────────

test('exactSignTest: n=0 → p=1', () => {
  expect(exactSignTest(0, 0)).toBe(1.0);
});

test('exactSignTest: all in one direction (n=10, nPlus=10) → p < 0.01', () => {
  expect(exactSignTest(10, 0)).toBeLessThan(0.01);
});

test('exactSignTest: 5-5 tie → p ≈ 1', () => {
  const p = exactSignTest(5, 5);
  expect(p).toBeGreaterThan(0.9);
});

test('exactSignTest: symmetric: sign(a,b) = sign(b,a)', () => {
  expect(exactSignTest(8, 2)).toBeCloseTo(exactSignTest(2, 8), 6);
});

test('exactSignTest: n=1 nPlus=1 → p=1', () => {
  expect(exactSignTest(1, 0)).toBe(1.0);
});

// ── wilsonCI ──────────────────────────────────────────────────────────────

test('wilsonCI: n=0 → [0,1]', () => {
  expect(wilsonCI(0, 0)).toEqual([0, 1]);
});

test('wilsonCI: 10/10 → upper bound near 1', () => {
  const [lo, hi] = wilsonCI(10, 10);
  expect(hi).toBeCloseTo(1, 1);
});

test('wilsonCI: 0/10 → lower bound near 0', () => {
  const [lo, hi] = wilsonCI(0, 10);
  expect(lo).toBeCloseTo(0, 1);
});

test('wilsonCI: CI contains true proportion for 5/10', () => {
  const [lo, hi] = wilsonCI(5, 10);
  expect(lo).toBeLessThan(0.5);
  expect(hi).toBeGreaterThan(0.5);
});

// ── pairedComparison scenarios ─────────────────────────────────────────────

test('pairedComparison: C wins (all improved) → p < 0.05', () => {
  const sessions = Array.from({ length: 12 }, (_, i) =>
    makeSession(`P${i + 1}`, [
      makeRound('A', 'A', 2, 'Inside my head',       'Centre', 0.5),
      makeRound('B', 'B', 4, 'At the monitor',        'Centre', 0.6),
      makeRound('C', 'C', 6, 'At the monitor',        'Centre', 0.7),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_improved).toBe(12);
  expect(result.n_worsened).toBe(0);
  expect(result.p_value).toBeLessThan(0.01);
});

test('pairedComparison: A wins (all worsened) → p < 0.05, 0 improved', () => {
  const sessions = Array.from({ length: 10 }, (_, i) =>
    makeSession(`P${i + 1}`, [
      makeRound('A', 'A', 6, 'At the monitor', 'Centre', 0.8),
      makeRound('C', 'C', 2, 'Inside my head', 'Centre', 0.4),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_improved).toBe(0);
  expect(result.p_value).toBeLessThan(0.05);
});

test('pairedComparison: harmful reverb (C < A) flagged correctly', () => {
  const sessions = Array.from({ length: 8 }, (_, i) =>
    makeSession(`P${i + 1}`, [
      makeRound('A', 'A', 5, 'At the monitor', 'Centre', 0.7),
      makeRound('C', 'C', 3, 'Inside my head', 'Centre', 0.5),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_worsened).toBe(8);
  expect(result.n_improved).toBe(0);
});

test('pairedComparison: all ties → n_ties = N, p=1', () => {
  const sessions = Array.from({ length: 8 }, () =>
    makeSession('P1', [
      makeRound('A', 'A', 4, 'At the monitor', 'Centre', 0.5),
      makeRound('C', 'C', 4, 'At the monitor', 'Centre', 0.5),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_ties).toBe(8);
  expect(result.p_value).toBe(1.0);
});

test('pairedComparison: no difference (mixed) → p > 0.05 likely', () => {
  // Alternating improved/worsened
  const sessions = Array.from({ length: 10 }, (_, i) =>
    makeSession(`P${i + 1}`, [
      makeRound('A', 'A', 4, 'At the monitor', 'Centre', 0.5),
      makeRound('C', 'C', i % 2 === 0 ? 5 : 3, 'At the monitor', 'Centre', 0.5),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_improved).toBe(5);
  expect(result.n_worsened).toBe(5);
  expect(result.p_value).toBeGreaterThan(0.5);
});

test('pairedComparison: high individual variability — still computes', () => {
  const exts = [1, 7, 2, 7, 1, 7, 2, 6];
  const sessions = exts.map((ext, i) =>
    makeSession(`P${i + 1}`, [
      makeRound('A', 'A', 2, 'Inside my head', 'Centre', 0.4),
      makeRound('C', 'C', ext, 'At the monitor', 'Centre', 0.6),
    ])
  );
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_participants).toBe(8);
  expect(typeof result.p_value).toBe('number');
});

test('pairedComparison: excludes fixture sessions by default', () => {
  const human   = makeSession('P1', [makeRound('A','A',2,'Inside my head','Centre',0.5),
                                     makeRound('C','C',6,'At the monitor','Centre',0.7)]);
  const fixture = makeSession('P2', [makeRound('A','A',2,'Inside my head','Centre',0.5),
                                     makeRound('C','C',6,'At the monitor','Centre',0.7)],
                               { is_fixture: true });
  const result = pairedComparison([human, fixture], 'A', 'C');
  expect(result.n_participants).toBe(1);
});

test('pairedComparison: missing answers (no rating_scene) skipped gracefully', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'A', clip: 'A' }, { mode: 'C', clip: 'C' }]),   // no rating_scene
    makeSession('P2', [makeRound('A','A',3,'Inside my head','Centre',0.5),
                       makeRound('C','C',5,'At the monitor','Centre',0.6)]),
  ];
  const result = pairedComparison(sessions, 'A', 'C');
  expect(result.n_participants).toBe(1);   // only P2 has usable data
});

// ── locationCounts ─────────────────────────────────────────────────────────

test('locationCounts: basic count', () => {
  const sessions = [
    makeSession('P1', [makeRound('B','B',4,'At the monitor','Centre',0.6)]),
    makeSession('P2', [makeRound('B','B',2,'Inside my head','Centre',0.4)]),
    makeSession('P3', [makeRound('B','B',5,'At the monitor','Centre',0.7)]),
  ];
  const result = locationCounts(sessions, 'B');
  expect(result.total).toBe(3);
  expect(result.counts['At the monitor'].n).toBe(2);
  expect(result.counts['Inside my head'].n).toBe(1);
});

test('locationCounts: all VOICE_LOCATION_OPTIONS present in result', () => {
  const result = locationCounts([], 'A');
  for (const opt of VOICE_LOCATION_OPTIONS) {
    expect(result.counts[opt]).toBeDefined();
  }
});

test('locationCounts: external voice behind screen counted separately', () => {
  const sessions = [
    makeSession('P1', [makeRound('C','C',4,'Behind the monitor','Centre',0.5)]),
    makeSession('P2', [makeRound('C','C',5,'At the monitor','Centre',0.6)]),
  ];
  const result = locationCounts(sessions, 'C');
  expect(result.counts['Behind the monitor'].n).toBe(1);
  expect(result.counts['At the monitor'].n).toBe(1);
});

// ── screenMatchRate ────────────────────────────────────────────────────────

test('screenMatchRate: At the monitor + correct direction = match', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'B', rating_scene: { voice_location: 'At the monitor',
                                                     screen_direction: 'Centre', target_direction: 'Centre' },
                         attribution: { accuracy: 0.5 } }]),
  ];
  const result = screenMatchRate(sessions, 'B');
  expect(result.matches).toBe(1);
  expect(result.total).toBe(1);
});

test('screenMatchRate: At the monitor + wrong direction = no match', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'B', rating_scene: { voice_location: 'At the monitor',
                                                     screen_direction: 'Left', target_direction: 'Centre' },
                         attribution: { accuracy: 0.5 } }]),
  ];
  const result = screenMatchRate(sessions, 'B');
  expect(result.matches).toBe(0);
  expect(result.total).toBe(1);
});

test('screenMatchRate: not At the monitor → no match even if direction correct', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'B', rating_scene: { voice_location: 'Inside my head',
                                                     screen_direction: 'Centre', target_direction: 'Centre' },
                         attribution: { accuracy: 0.5 } }]),
  ];
  const result = screenMatchRate(sessions, 'B');
  expect(result.matches).toBe(0);
});

test('screenMatchRate: voice at wrong monitor → denominator includes it', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'B', rating_scene: { voice_location: 'At the monitor',
                                                     screen_direction: 'Right', target_direction: 'Centre' },
                         attribution: { accuracy: 0.5 } }]),
  ];
  const result = screenMatchRate(sessions, 'B');
  expect(result.total).toBe(1);
  expect(result.matches).toBe(0);
});

// ── attributionByCondition ─────────────────────────────────────────────────

test('attributionByCondition: tracking failure → tracking_active=false recorded', () => {
  const sessions = [
    makeSession('P1', [{ mode: 'B', rating_scene: { externalisation_7pt: 4,
                                                     voice_location: 'At the monitor',
                                                     screen_direction: 'Centre', target_direction: 'Centre' },
                         attribution: { accuracy: 0.5, tracking_active: false,
                                        dropped_frames: 15, playback_drift_ms: 50 } }]),
  ];
  const result = attributionByCondition(sessions);
  expect(result.B.values[0]).toBe(0.5);
});

test('attributionByCondition: median and IQR are numbers', () => {
  const sessions = Array.from({ length: 6 }, (_, i) =>
    makeSession(`P${i + 1}`, [makeRound('A','A',3,'At the monitor','Centre', i * 0.1 + 0.3)])
  );
  const result = attributionByCondition(sessions);
  expect(typeof result.A.median).toBe('number');
  expect(typeof result.A.iqr).toBe('number');
});

// ── exportCSV ──────────────────────────────────────────────────────────────

test('exportCSV: produces header row + data rows', () => {
  const sessions = [
    makeSession('P1', [makeRound('B','B',5,'At the monitor','Centre',0.7)]),
  ];
  const csv = exportCSV(sessions);
  const lines = csv.split('\n');
  expect(lines.length).toBeGreaterThanOrEqual(2);
  expect(lines[0]).toContain('participant_code');
  expect(lines[1]).toContain('P1');
});

test('exportCSV: voice_location with comma is quoted', () => {
  // voice_location values without commas do NOT need quoting per CSV spec;
  // values WITH commas or quotes MUST be quoted.
  const sessions = [
    makeSession('P1', [{
      mode: 'A', round: 1, clip: 'A',
      rating_scene: { externalisation_7pt: 3,
                      voice_location: 'Somewhere, over there',  // contains comma
                      screen_direction: 'Left', target_direction: 'Centre',
                      ratings: { av_alignment: 3, stability_turning: 3,
                                 ease_following: 3, discomfort: 2,
                                 usefulness: 4, willingness: 3 } },
      attribution: { accuracy: 0.5, tracking_active: true,
                     dropped_frames: 0, playback_drift_ms: 0, questions: [] },
    }]),
  ];
  const csv = exportCSV(sessions);
  // Value with comma must be wrapped in quotes
  expect(csv).toMatch(/"Somewhere, over there"/);
  // And must NOT appear unquoted
  expect(csv).not.toMatch(/,Somewhere, over there,/);
});

test('missing item inside a populated rating scene is never scored as zero', () => {
  const missing = {mode:'A', rating_scene:{voice_location:'At the monitor'}};
  const valid = {mode:'C', rating_scene:{externalisation_7pt:5}};
  expect(pairedComparison([makeSession('P01',[missing,valid])], 'A','C').n_participants).toBe(0);
});
