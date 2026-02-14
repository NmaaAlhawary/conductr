/**
 * EventBridge — decoupling layer that translates engine/director events
 * into visualization API calls.
 */

import { CHANNEL_TO_TRACK } from './constants.js';

export class EventBridge {
  constructor(cityViz) {
    this._viz = cityViz;
    this._highways = cityViz.highways;
    this._pulses = cityViz.pulses;
    this._atmosphere = cityViz.atmosphere;
    this._moodCamera = cityViz.moodCamera;
  }

  /** Called every clock tick with engine events. Spawn pulses on highways. */
  onTick(events, step, barCount) {
    for (const ev of events) {
      const trackIdx = CHANNEL_TO_TRACK[ev.channel];
      if (trackIdx === undefined) continue;

      const curve = this._highways.getCurve(trackIdx);
      if (curve) {
        this._pulses.spawnEnginePulse(curve, trackIdx, ev.velocity);
      }
    }
  }

  /** Called at bar boundaries. Update highway energy from reactive metrics. */
  onBarBoundary(barCount, metrics) {
    if (!metrics) return;

    // Use density and velocity to compute per-track energy
    // Since we get aggregate metrics, distribute energy based on
    // density and velocity normalized to 0-1
    const densityNorm = Math.min(metrics.notes_per_second / 8, 1);
    const velNorm = (metrics.avg_velocity || 64) / 127;
    const energy = densityNorm * 0.6 + velNorm * 0.4;

    // Apply to all tracks with slight variation
    for (let i = 0; i < 4; i++) {
      this._highways.setEnergy(i, energy * (0.7 + Math.random() * 0.3));
    }
  }

  /** Called when the player hits a note. Distinct cyan visual. */
  onPlayerNote(note, velocity) {
    this._pulses.spawnPlayerPulse(this._viz.camera.position, velocity);
  }

  /** Called when the Opus director responds. Shift mood/atmosphere/camera. */
  onDirectorResponse(response) {
    if (!response) return;

    if (response.musical_intent) {
      this._moodCamera.setMoodFromText(response.musical_intent);
      this._atmosphere.setMood(this._moodCamera._currentMood);
    }
  }
}
