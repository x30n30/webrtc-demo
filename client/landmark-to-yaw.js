/**
 * Converts MediaPipe FaceMesh landmarks to head yaw in degrees.
 *
 * Key indices:
 *   4   — nose tip
 *   234 — left face edge
 *   454 — right face edge
 *   33  — left eye outer corner  (used by YawEstimator for IOD)
 *   263 — right eye outer corner (used by YawEstimator for IOD)
 *
 * Returns yaw in degrees, clamped to ±45°.
 * Positive means the listener turns right. Facing a camera, their nose
 * moves towards image left. CSS preview transforms do not affect pixels.
 */
function landmarkToYaw(landmarks, mirroredInput = false) {
  const nose  = landmarks[4];
  const left  = landmarks[234];
  const right = landmarks[454];

  const centerX    = (left.x + right.x) / 2;
  const halfWidth  = Math.abs(right.x - left.x) / 2;

  if (halfWidth < 0.001) return 0;

  const normalized = (nose.x - centerX) / halfWidth;
  const clamped    = Math.max(-1, Math.min(1, normalized));
  return clamped === 0 ? 0 : clamped * (mirroredInput ? 45 : -45);
}

/**
 * Distance-corrected yaw estimator.
 *
 * MediaPipe face geometry scales with distance: a face close to the
 * camera has the same nose offset ratio as one far away, but the
 * eye-corner inter-ocular distance (IOD) in normalised coordinates is
 * larger up close.  After a one-time seated calibrate() call the
 * estimator scales the raw yaw by (baselineIod / currentIod) so that
 * yaw tracks head rotation rather than proximity.
 */
class YawEstimator {
  constructor() {
    /** @type {number|null} IOD captured at calibration time, or null. */
    this.baselineIod = null;
  }

  /**
   * Store the inter-ocular distance from the given landmark set as the
   * reference distance.  Call once while the participant is seated at
   * the intended working distance.
   * @param {Array} landmarks  MediaPipe FaceMesh landmark array (468 items).
   */
  calibrate(landmarks) {
    const le = landmarks[33];   // left eye outer corner
    const re = landmarks[263];  // right eye outer corner
    this.baselineIod = Math.abs(re.x - le.x);
  }

  /**
   * Estimate yaw in degrees, clamped to ±45°.
   * Without prior calibration behaves identically to landmarkToYaw().
   * @param {Array} landmarks  MediaPipe FaceMesh landmark array.
   * @returns {number}
   */
  estimate(landmarks, mirroredInput = false) {
    const raw = landmarkToYaw(landmarks, mirroredInput);
    if (this.baselineIod === null) return raw;

    const le = landmarks[33];
    const re = landmarks[263];
    const currentIod = Math.abs(re.x - le.x);
    if (currentIod < 0.001) return raw;

    const scale = this.baselineIod / currentIod;
    return Math.max(-45, Math.min(45, raw * scale));
  }

  /** Clear distance calibration; subsequent estimate() returns uncorrected yaw. */
  reset() {
    this.baselineIod = null;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { landmarkToYaw, YawEstimator };
}
