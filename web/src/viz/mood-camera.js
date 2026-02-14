/**
 * MoodCamera — keyword-driven camera presets with exponential lerp
 * transitions and gentle sinusoidal idle drift.
 */

import * as THREE from 'three';
import { MOOD_PRESETS, MOOD_KEYWORDS } from './constants.js';

const LERP_SPEED = 0.5; // per second
const DRIFT_AMPLITUDE = 0.8;
const DRIFT_SPEED = 0.15;

export class MoodCamera {
  constructor(camera) {
    this._camera = camera;

    const d = MOOD_PRESETS.default;
    this._pos = new THREE.Vector3(...d.cameraPos);
    this._lookAt = new THREE.Vector3(...d.cameraLookAt);
    this._fov = d.fov;

    this._targetPos = this._pos.clone();
    this._targetLookAt = this._lookAt.clone();
    this._targetFov = this._fov;

    this._driftTime = 0;
    this._currentMood = 'default';

    this._apply();
  }

  /** Parse musical_intent text and shift to matching mood. */
  setMoodFromText(text) {
    if (!text) return;
    const lower = text.toLowerCase();

    for (const [mood, keywords] of Object.entries(MOOD_KEYWORDS)) {
      for (const kw of keywords) {
        if (lower.includes(kw)) {
          this._setMood(mood);
          return;
        }
      }
    }
    // No keyword match — stay at current mood
  }

  setMood(moodName) {
    this._setMood(moodName);
  }

  _setMood(moodName) {
    if (moodName === this._currentMood) return;
    const preset = MOOD_PRESETS[moodName] || MOOD_PRESETS.default;
    this._targetPos.set(...preset.cameraPos);
    this._targetLookAt.set(...preset.cameraLookAt);
    this._targetFov = preset.fov;
    this._currentMood = moodName;
  }

  update(dt) {
    const t = 1 - Math.exp(-LERP_SPEED * dt);

    this._pos.lerp(this._targetPos, t);
    this._lookAt.lerp(this._targetLookAt, t);
    this._fov += (this._targetFov - this._fov) * t;

    // Idle drift
    this._driftTime += dt;
    const driftX = Math.sin(this._driftTime * DRIFT_SPEED) * DRIFT_AMPLITUDE;
    const driftY = Math.cos(this._driftTime * DRIFT_SPEED * 0.7) * DRIFT_AMPLITUDE * 0.5;

    this._camera.position.set(
      this._pos.x + driftX,
      this._pos.y + driftY,
      this._pos.z,
    );
    this._camera.fov = this._fov;
    this._camera.updateProjectionMatrix();
    this._camera.lookAt(this._lookAt);
  }

  reset() {
    this._currentMood = '';
    this._setMood('default');
  }

  _apply() {
    this._camera.position.copy(this._pos);
    this._camera.fov = this._fov;
    this._camera.updateProjectionMatrix();
    this._camera.lookAt(this._lookAt);
  }
}
