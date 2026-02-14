/**
 * Atmosphere — mood-driven fog, ambient light, and bloom adjustments.
 * All transitions use exponential lerp for smooth ~4-6 second shifts.
 */

import * as THREE from 'three';
import { MOOD_PRESETS } from './constants.js';

const LERP_SPEED = 0.4; // per second — exponential decay factor

export class Atmosphere {
  constructor(scene, ambientLight, bloomPass) {
    this._scene = scene;
    this._ambient = ambientLight;
    this._bloom = bloomPass;

    // Current animated values
    this._fogColor = new THREE.Color(MOOD_PRESETS.default.fogColor);
    this._fogDensity = MOOD_PRESETS.default.fogDensity;
    this._ambientColor = new THREE.Color(MOOD_PRESETS.default.ambientColor);
    this._ambientIntensity = MOOD_PRESETS.default.ambientIntensity;
    this._bloomStrength = MOOD_PRESETS.default.bloomStrength;

    // Targets
    this._targetFogColor = this._fogColor.clone();
    this._targetFogDensity = this._fogDensity;
    this._targetAmbientColor = this._ambientColor.clone();
    this._targetAmbientIntensity = this._ambientIntensity;
    this._targetBloomStrength = this._bloomStrength;

    // Apply initial
    this._apply();
  }

  setMood(moodName) {
    const preset = MOOD_PRESETS[moodName] || MOOD_PRESETS.default;
    this._targetFogColor.set(preset.fogColor);
    this._targetFogDensity = preset.fogDensity;
    this._targetAmbientColor.set(preset.ambientColor);
    this._targetAmbientIntensity = preset.ambientIntensity;
    this._targetBloomStrength = preset.bloomStrength;
  }

  update(dt) {
    const t = 1 - Math.exp(-LERP_SPEED * dt);

    this._fogColor.lerp(this._targetFogColor, t);
    this._fogDensity += (this._targetFogDensity - this._fogDensity) * t;
    this._ambientColor.lerp(this._targetAmbientColor, t);
    this._ambientIntensity += (this._targetAmbientIntensity - this._ambientIntensity) * t;
    this._bloomStrength += (this._targetBloomStrength - this._bloomStrength) * t;

    this._apply();
  }

  reset() {
    this.setMood('default');
  }

  _apply() {
    if (this._scene.fog) {
      this._scene.fog.color.copy(this._fogColor);
      this._scene.fog.density = this._fogDensity;
    }
    this._scene.background = this._fogColor.clone();
    this._ambient.color.copy(this._ambientColor);
    this._ambient.intensity = this._ambientIntensity;
    if (this._bloom) {
      this._bloom.strength = this._bloomStrength;
    }
  }
}
