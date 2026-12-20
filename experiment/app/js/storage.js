/**
 * storage.js — Incremental session persistence and crash recovery.
 *
 * Strategy:
 *  1. Every state change is written to localStorage immediately.
 *  2. On each save, a POST to /api/save is attempted (fire-and-forget).
 *  3. On page load, if a partial session is found in localStorage,
 *     the facilitator is prompted to recover or discard it.
 *
 * Keys in localStorage:
 *   experiment_session        — current full session object
 *   experiment_participant    — { code, sessionId } of active session
 */

'use strict';

const STORAGE_KEY = 'experiment_session';
const META_KEY    = 'experiment_participant';
const SERVER_URL  = '/api/save';

let _dirty = false;
let _flushTimer = null;

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Save a full or partial session object.
 * Always writes to localStorage; also POSTs to server if online.
 */
function saveSession(sessionData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionData));
    localStorage.setItem(META_KEY, JSON.stringify({
      code: sessionData.participant_code,
      sessionId: sessionData.session_id,
      ts: Date.now(),
    }));
  } catch (e) {
    console.warn('[storage] localStorage write failed:', e);
  }
  _scheduleFlush(sessionData);
}

/**
 * Attempt to load a partial session from localStorage.
 * Returns null if none exists.
 */
function loadPartialSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/**
 * Load session metadata without the full payload.
 * Returns { code, sessionId, ts } or null.
 */
function loadSessionMeta() {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/**
 * Discard any saved partial session.
 */
function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(META_KEY);
  _dirty = false;
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null; }
}

/**
 * Immediately POST to server without waiting.
 * Returns a Promise that resolves to { saved: filename } or null on failure.
 */
async function flushToServer(sessionData) {
  try {
    const res = await fetch(SERVER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sessionData),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn('[storage] server flush failed:', e.message);
    return null;
  }
}

/**
 * Save consent record separately (server-only, not stored in localStorage).
 */
async function saveConsent(consentData) {
  try {
    const payload = { ...consentData, record_type: 'consent' };
    const res = await fetch(SERVER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.warn('[storage] consent save failed:', e.message);
    return null;
  }
}

/**
 * List session files saved on the server.
 */
async function listExports() {
  try {
    const res = await fetch('/api/list-exports');
    return res.ok ? (await res.json()).files : [];
  } catch (e) {
    return [];
  }
}

// ── Internal ───────────────────────────────────────────────────────────────

function _scheduleFlush(data) {
  _dirty = true;
  if (_flushTimer) clearTimeout(_flushTimer);
  // Debounce: flush 2 s after last change
  _flushTimer = setTimeout(async () => {
    if (_dirty) {
      await flushToServer(data);
      _dirty = false;
    }
  }, 2000);
}

// ── Module export ──────────────────────────────────────────────────────────

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { saveSession, loadPartialSession, loadSessionMeta,
                     clearSession, flushToServer, saveConsent, listExports };
}
