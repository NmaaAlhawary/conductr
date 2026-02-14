/**
 * Fallback Director — Rule-based energy/silence/pitch-range mapping.
 * Used when the Opus API is unavailable or a call is already pending.
 */

/** Clamp a value between min and max. */
function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * @param {object} performance - Metrics from PerformanceAnalyzer.analyze()
 * @param {object} currentParams - Current engine parameter values
 * @param {object} [deltas] - Significant change deltas from detectSignificantChange()
 * @returns {{ musical_intent: string, params: object, transition: string }}
 */
export function fallbackDirector(performance, currentParams, deltas) {
  const params = { ...currentParams };
  const vel = performance.avg_velocity;
  let intent = 'Auto-following performer energy';

  // Bigger adjustment step when reacting to sudden changes
  const step = deltas ? 20 : 15;

  // Proportional energy mapping — velocity (0-127) drives density target
  // Map velocity to a density range: vel 0→20, vel 64→64, vel 127→120
  if (vel > 0) {
    const targetDensity = clamp(Math.round(vel * 0.85 + 10), 20, 120);
    const drumDensity = params.drum_density ?? 64;
    const melodyDensity = params.melody_density ?? 64;
    params.drum_density = clamp(drumDensity + clamp(targetDensity - drumDensity, -step, step), 20, 127);
    params.melody_density = clamp(melodyDensity + clamp(targetDensity - melodyDensity, -step, step), 20, 127);
  }

  // Note density also influences bass movement
  if (performance.notes_per_second > 3) {
    params.bass_movement = clamp((params.bass_movement ?? 60) + 10, 0, 127);
    intent = 'Matching high performer energy';
  } else if (performance.notes_per_second > 0 && performance.notes_per_second < 1) {
    params.bass_movement = clamp((params.bass_movement ?? 60) - 10, 0, 127);
    intent = 'Pulling back to match sparse playing';
  }

  // React to significant deltas
  if (deltas) {
    if (deltas.velocity_shift) {
      const dir = deltas.velocity_shift > 0 ? 1 : -1;
      params.drum_density = clamp((params.drum_density ?? 64) + dir * 20, 20, 127);
      params.melody_density = clamp((params.melody_density ?? 64) + dir * 20, 20, 127);
      intent = deltas.velocity_shift > 0
        ? 'Surging with your energy burst'
        : 'Pulling way back with your drop';
    }
    if (deltas.activity_transition === 'silence_to_active') {
      params.track_mute = [false, false, false, false];
      intent = 'Band back — welcome back!';
    } else if (deltas.activity_transition === 'active_to_silence') {
      params.track_mute = [false, false, true, true];
      intent = 'Stripping down — just rhythm section';
    }
  }

  // Very high silence — reduce density but DON'T mute tracks
  // Only mute if nearly silent for the whole window
  if (performance.silence_ratio > 0.85) {
    params.drum_density = clamp((params.drum_density ?? 64) - 20, 20, 127);
    params.bass_density = clamp((params.bass_density ?? 64) - 15, 20, 127);
    params.melody_density = clamp((params.melody_density ?? 64) - 15, 20, 127);
    params.track_mute = [false, false, true, true];
    intent = 'Stripping down — waiting for performer';
  } else {
    // Always unmute when performer is active
    params.track_mute = [false, false, false, false];
  }

  // Wide pitch range → increase melody complexity
  if (performance.pitch_range_semitones > 12) {
    params.melody_complexity = clamp((params.melody_complexity ?? 50) + 15, 0, 127);
    intent = 'Opening up melody to match your range';
  }

  // Velocity trend — if building, nudge density up
  if (performance.velocity_trend > 15) {
    params.drum_density = clamp((params.drum_density ?? 64) + 5, 20, 127);
    intent = 'Building with your crescendo';
  } else if (performance.velocity_trend < -15) {
    params.drum_density = clamp((params.drum_density ?? 64) - 5, 20, 127);
    intent = 'Easing down with your dynamics';
  }

  // Key detection — follow the performer's tonality
  if (performance.detected_scale && performance.key_confidence > 0.4) {
    const detectedScale = performance.detected_scale;
    const detectedRoot = performance.detected_root;

    // Only change scale if it's different from current
    if (detectedScale !== params.scale) {
      params.scale = detectedScale;
      intent = `Shifting to ${performance.detected_root_name} ${detectedScale}`;
    }

    // Always update root to follow the performer
    if (detectedRoot !== null && detectedRoot !== params.root) {
      params.root = detectedRoot;
      if (detectedScale === params.scale) {
        intent = `Following your key — ${performance.detected_root_name} ${detectedScale}`;
      }
    }
  }

  return {
    musical_intent: intent,
    params,
    transition: 'gradual_2bars',
  };
}
