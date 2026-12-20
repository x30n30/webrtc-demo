/**
 * analysis.js — Scoring, statistics and data export for the experiment.
 *
 * Implements:
 *  - Attribution scoring (accuracy, per-speaker breakdown)
 *  - Exact two-sided sign test + Wilson CI
 *  - Paired externalisation comparison (C vs A primary)
 *  - Voice-location frequency counts (never averaged)
 *  - Screen-match rate (At the monitor + correct direction)
 *  - Attribution accuracy by condition (median ± IQR)
 *  - CSV and JSON export with full data dictionary
 */

'use strict';

// ── Attribution scoring ────────────────────────────────────────────────────

function scoreAttribution(responses, clip, scripts) {
  const script = scripts.find(s => s.clip === clip);
  if (!script) throw new Error(`scoreAttribution: unknown clip "${clip}"`);
  const answers = script.questions.map(q => q.answer);
  if (responses.length !== answers.length)
    throw new Error(`scoreAttribution: expected ${answers.length} responses, got ${responses.length}`);

  let correct = 0;
  const perSpeaker = { L: { hit: 0, n: 0 }, C: { hit: 0, n: 0 }, R: { hit: 0, n: 0 } };
  const details = [];
  for (let i = 0; i < responses.length; i++) {
    const r = responses[i];
    const a = answers[i];
    const hit = r === a;
    if (r === 'MISSED') {
      details.push({q_index:i,response:r,correct:a,correct_flag:null});
      continue;
    }
    if (hit) correct++;
    if (a in perSpeaker) {
      perSpeaker[a].n++;
      if (hit) perSpeaker[a].hit++;
    }
    details.push({ q_index: i, response: r, correct: a, correct_flag: hit });
  }
  return {
    correct,
    total: answers.length,
    accuracy: responses.some(r=>r!=='MISSED') ? correct / responses.filter(r=>r!=='MISSED').length : null,
    missed: responses.filter(r=>r==='MISSED').length,
    per_speaker: perSpeaker,
    details,
  };
}

// ── Exact sign test ────────────────────────────────────────────────────────

function logBinomCoeff(n, k) {
  // log C(n,k) using log-gamma for numerical stability
  if (k < 0 || k > n) return -Infinity;
  if (k === 0 || k === n) return 0;
  let lc = 0;
  for (let i = 0; i < k; i++) lc += Math.log(n - i) - Math.log(i + 1);
  return lc;
}

function binomPMF(k, n, p) {
  if (n === 0) return k === 0 ? 1 : 0;
  const lp = logBinomCoeff(n, k) + k * Math.log(p + 1e-300) + (n - k) * Math.log(1 - p + 1e-300);
  return Math.exp(lp);
}

/**
 * Exact two-sided sign test.
 * @param {number} nPlus   Number of trials where B > A
 * @param {number} nMinus  Number of trials where B < A
 * @returns {number} two-sided p-value
 */
function exactSignTest(nPlus, nMinus) {
  const n = nPlus + nMinus;
  if (n === 0) return 1.0;
  const nSmall = Math.min(nPlus, nMinus);
  let pTail = 0;
  for (let k = 0; k <= nSmall; k++) pTail += binomPMF(k, n, 0.5);
  return Math.min(1.0, 2 * pTail);
}

/**
 * Wilson score 95% confidence interval for a proportion.
 */
function wilsonCI(nSuccess, n, z = 1.96) {
  if (n === 0) return [0, 1];
  const p = nSuccess / n;
  const denom = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denom;
  const margin = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

// ── Paired externalisation comparison ─────────────────────────────────────

/**
 * Compare externalisation ratings between two conditions across sessions.
 * C vs A is the primary comparison; B vs A and C vs B are exploratory.
 *
 * @param {object[]} sessions  Array of session export objects
 * @param {string}   condA     Baseline condition label
 * @param {string}   condB     Comparison condition label
 * @returns {object} nImproved, nWorsened, nTies, pValue, ci, pairs
 */
function pairedComparison(sessions, condA, condB) {
  const pairs = [];
  const valid = r => { const v = r.rating_scene?.externalisation_7pt; return Number.isInteger(v) && v >= 1 && v <= 7; };
  for (const session of sessions) {
    if (session.is_fixture) continue;   // exclude synthetic runs by default
    const roundsA = (session.rounds || []).filter(r => r.mode === condA && valid(r));
    const roundsB = (session.rounds || []).filter(r => r.mode === condB && valid(r));
    if (!roundsA.length || !roundsB.length) continue;
    const extA = roundsA.reduce((s, r) => s + (r.rating_scene.externalisation_7pt || 0), 0) / roundsA.length;
    const extB = roundsB.reduce((s, r) => s + (r.rating_scene.externalisation_7pt || 0), 0) / roundsB.length;
    pairs.push({ participant: session.participant_code, a: extA, b: extB,
                 diff: extB - extA });
  }

  let nImproved = 0, nWorsened = 0, nTies = 0;
  for (const p of pairs) {
    if (p.diff > 0) nImproved++;
    else if (p.diff < 0) nWorsened++;
    else nTies++;
  }

  const pValue = exactSignTest(nImproved, nWorsened);
  const ci = wilsonCI(nImproved, nImproved + nWorsened);

  return {
    comparison: `${condB} vs ${condA}`,
    n_participants: pairs.length,
    n_improved: nImproved,
    n_worsened: nWorsened,
    n_ties: nTies,
    p_value: +pValue.toFixed(4),
    ci_improvement_95: [+ci[0].toFixed(3), +ci[1].toFixed(3)],
    pairs,
  };
}

// ── Voice-location counts ──────────────────────────────────────────────────

const VOICE_LOCATION_OPTIONS = [
  'Inside my head',
  'At the surface of my head',
  'Between myself and the monitor',
  'At the monitor',
  'Behind the monitor',
  'Somewhere else',
  'Unable to determine',
];

const SCREEN_DIRECTION_OPTIONS = ['Left', 'Centre', 'Right', 'Elsewhere', 'Unsure'];

/**
 * Count voice-location responses per condition.
 * Never averages category codes.
 */
function locationCounts(sessions, condition) {
  const counts = Object.fromEntries(VOICE_LOCATION_OPTIONS.map(o => [o, 0]));
  let total = 0;
  for (const session of sessions) {
    for (const round of (session.rounds || [])) {
      if (round.mode !== condition || !round.rating_scene) continue;
      const loc = round.rating_scene.voice_location;
      if (loc && loc in counts) { counts[loc]++; total++; }
    }
  }
  const result = {};
  for (const [opt, n] of Object.entries(counts)) {
    result[opt] = { n, pct: total > 0 ? +(100 * n / total).toFixed(1) : 0 };
  }
  return { condition, counts: result, total };
}

/**
 * Screen-match rate: "At the monitor" + correct screen direction, per condition.
 * Denominator is all rating-scene trials for the condition (including missings).
 */
function screenMatchRate(sessions, condition) {
  let matches = 0, total = 0;
  for (const session of sessions) {
    for (const round of (session.rounds || [])) {
      if (round.mode !== condition || !round.rating_scene) continue;
      const rs = round.rating_scene;
      if (rs.voice_location === undefined && rs.screen_direction === undefined) continue;
      total++;
      if (rs.voice_location === 'At the monitor' &&
          rs.screen_direction === rs.target_direction) {
        matches++;
      }
    }
  }
  return {
    condition,
    matches,
    total,
    rate: total > 0 ? +(matches / total).toFixed(3) : null,
  };
}

// ── Attribution accuracy by condition ─────────────────────────────────────

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function percentile(arr, p) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = (p / 100) * (s.length - 1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

/**
 * Attribution accuracy summary per condition.
 * Reports median and IQR; individual values preserved for participant-level analysis.
 */
function attributionByCondition(sessions) {
  const perCond = { A: [], B: [], C: [] };
  for (const session of sessions) {
    for (const round of (session.rounds || [])) {
      const mode = round.mode;
      if (!(mode in perCond)) continue;
      const acc = round.attribution && round.attribution.accuracy;
      if (acc !== undefined && acc !== null) perCond[mode].push(acc);
    }
  }
  const result = {};
  for (const [cond, accs] of Object.entries(perCond)) {
    if (!accs.length) { result[cond] = null; continue; }
    const med = median(accs);
    const q1  = percentile(accs, 25);
    const q3  = percentile(accs, 75);
    result[cond] = {
      n: accs.length,
      median: +med.toFixed(3),
      q1: +q1.toFixed(3),
      q3: +q3.toFixed(3),
      iqr: +(q3 - q1).toFixed(3),
      values: accs,
    };
  }
  return result;
}

// ── Full analysis report ───────────────────────────────────────────────────

function fullAnalysis(sessions, scripts) {
  const human = sessions.filter(s => !s.is_fixture);
  return {
    n_human: human.length,
    n_fixture: sessions.length - human.length,
    primary: pairedComparison(human, 'A', 'C'),
    exploratory: {
      B_vs_A: pairedComparison(human, 'A', 'B'),
      C_vs_B: pairedComparison(human, 'B', 'C'),
    },
    location: {
      A: locationCounts(human, 'A'),
      B: locationCounts(human, 'B'),
      C: locationCounts(human, 'C'),
    },
    screen_match: {
      A: screenMatchRate(human, 'A'),
      B: screenMatchRate(human, 'B'),
      C: screenMatchRate(human, 'C'),
    },
    attribution: attributionByCondition(human),
  };
}

// ── CSV export ─────────────────────────────────────────────────────────────

const CSV_COLUMNS = [
  'participant_code', 'session_id', 'is_fixture', 'commit',
  'mode', 'round_number', 'clip', 'mode_order', 'clip_order',
  'ir_hash', 'ir_wet', 'target_direction',
  'externalisation_7pt',
  'voice_location', 'screen_direction',
  'rating_av_alignment', 'rating_stability_turning',
  'rating_ease_following', 'rating_discomfort',
  'rating_usefulness', 'rating_willingness',
  'attribution_accuracy', 'dropped_frames', 'tracking_active',
  'playback_drift_ms',
  'q1_resp', 'q1_ok', 'q2_resp', 'q2_ok',
  'q3_resp', 'q3_ok', 'q4_resp', 'q4_ok',
  'q5_resp', 'q5_ok', 'q6_resp', 'q6_ok',
  'response_time_ms_mean',
];

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function exportCSV(sessions) {
  const rows = [CSV_COLUMNS.join(',')];

  for (const session of sessions) {
    for (const round of (session.rounds || [])) {
      const rs  = round.rating_scene  || {};
      const att = round.attribution   || {};
      const qs  = att.questions       || [];
      const rat = rs.ratings          || {};

      const rtMean = qs.length
        ? +(qs.reduce((s, q) => s + (q.response_time_ms || 0), 0) / qs.length).toFixed(0)
        : '';

      const row = [
        session.participant_code, session.session_id,
        session.is_fixture ? 1 : 0, session.commit,
        round.mode, round.round, round.clip,
        session.mode_order, session.clip_order,
        session.ir_hash, session.ir_wet,
        rs.target_direction,
        rs.externalisation_7pt,
        rs.voice_location, rs.screen_direction,
        rat.av_alignment, rat.stability_turning,
        rat.ease_following, rat.discomfort,
        rat.usefulness, rat.willingness,
        att.accuracy != null ? +att.accuracy.toFixed(3) : '',
        att.dropped_frames || 0,
        att.tracking_active ? 1 : 0,
        att.playback_drift_ms || 0,
        ...[0, 1, 2, 3, 4, 5].flatMap(i => [
          qs[i] ? qs[i].response : '',
          qs[i]?.correct_flag != null ? (qs[i].correct_flag ? 1 : 0) : '',
        ]),
        rtMean,
      ];

      rows.push(row.map(csvEscape).join(','));
    }
  }

  return rows.join('\n');
}

// ── Data dictionary ────────────────────────────────────────────────────────

const DATA_DICTIONARY = {
  participant_code: 'P01–P24 or custom facilitator code',
  session_id:       'ISO timestamp + participant code',
  is_fixture:       '1 = synthetic/fixture run; 0 = human participant',
  commit:           'Git commit hash of experiment app',
  mode:             'Rendering condition: A=mono, B=HRTF, C=HRTF+reverb',
  round_number:     '1, 2, or 3',
  clip:             'Conversation clip label: A, B, or C',
  mode_order:       'Latin-square condition sequence for this participant',
  clip_order:       'Clip assignment sequence for this participant',
  ir_hash:          'SHA-256 of the IR WAV used (truncated 16 chars)',
  ir_wet:           'Wet gain applied to convolver in Mode C',
  target_direction: 'Actual target speaker screen position: Left, Centre, or Right',
  externalisation_7pt: '1 (inside head) – 7 (fully external)',
  voice_location:   'Perceived voice depth: one of 7 category options',
  screen_direction: 'Perceived screen direction: Left/Centre/Right/Elsewhere/Unsure',
  rating_av_alignment: '1–7: voice seemed to come from the person on screen',
  rating_stability_turning: '1–7: voice stayed in place when turning head',
  rating_ease_following: '1–7: easy to follow who was speaking',
  rating_discomfort: '1–7: listening was uncomfortable (higher = more discomfort)',
  rating_usefulness: '1–7: useful for video meetings',
  rating_willingness: '1–7: would enable this feature',
  attribution_accuracy: 'Proportion of correct speaker attributions (0–1)',
  dropped_frames:   'Count of tracking frames dropped during this round',
  tracking_active:  '1 if head tracking was active throughout round',
  playback_drift_ms: 'Measured A/V drift at end of round (ms)',
  q1_resp_to_q6_resp: 'Participant attribution response: L, C, R, or U (unsure)',
  q1_ok_to_q6_ok:  '1 if attribution correct, 0 otherwise',
  response_time_ms_mean: 'Mean response time across 6 attribution questions (ms)',
};

// ── Module export ──────────────────────────────────────────────────────────

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    scoreAttribution,
    binomPMF, exactSignTest, wilsonCI,
    pairedComparison,
    locationCounts, screenMatchRate,
    attributionByCondition,
    fullAnalysis,
    exportCSV,
    DATA_DICTIONARY,
    VOICE_LOCATION_OPTIONS,
    SCREEN_DIRECTION_OPTIONS,
  };
}
