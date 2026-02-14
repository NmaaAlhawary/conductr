/**
 * PulsePool — object-pooled particle system for note-hit pulses.
 * Engine pulses travel along highway spline curves; player pulses spawn near camera.
 * Uses Points + custom ShaderMaterial with additive blending.
 */

import * as THREE from 'three';
import { PULSE, TRACK_COLOR_ARRAY, PLAYER_COLOR } from './constants.js';

const VERTEX_SHADER = `
  attribute float size;
  attribute float alpha;
  varying float vAlpha;
  void main() {
    vAlpha = alpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * (200.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  varying float vAlpha;
  uniform vec3 color;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(color, glow * vAlpha);
  }
`;

class PulsePoints {
  constructor(scene, poolSize, defaultColor) {
    this._poolSize = poolSize;
    this._defaultColor = new THREE.Color(defaultColor);

    // Per-pulse state
    this._active = new Uint8Array(poolSize);
    this._progress = new Float32Array(poolSize);
    this._lifetime = new Float32Array(poolSize);
    this._trackIdx = new Int8Array(poolSize).fill(-1);
    this._speed = new Float32Array(poolSize);
    this._curves = new Array(poolSize).fill(null);

    // Geometry attributes
    const positions = new Float32Array(poolSize * 3);
    const sizes = new Float32Array(poolSize);
    const alphas = new Float32Array(poolSize);

    this._geometry = new THREE.BufferGeometry();
    this._geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this._geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    this._geometry.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));

    this._material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: { color: { value: this._defaultColor } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this._points = new THREE.Points(this._geometry, this._material);
    scene.add(this._points);
  }

  /** Spawn a pulse along a curve. Returns index or -1 if pool exhausted. */
  spawn(curve, trackIdx, velocity) {
    const idx = this._findFree();
    if (idx === -1) return -1;

    this._active[idx] = 1;
    this._progress[idx] = 0;
    this._lifetime[idx] = 0;
    this._trackIdx[idx] = trackIdx;
    this._curves[idx] = curve;
    this._speed[idx] = PULSE.speed * (0.7 + (velocity / 127) * 0.6);

    const sizeAttr = this._geometry.getAttribute('size');
    sizeAttr.array[idx] = PULSE.baseSize * (0.5 + (velocity / 127) * 0.5);
    sizeAttr.needsUpdate = true;

    return idx;
  }

  /** Spawn a pulse at a fixed position (for player input). */
  spawnAt(position, velocity, sizeMul) {
    const idx = this._findFree();
    if (idx === -1) return -1;

    this._active[idx] = 1;
    this._progress[idx] = -1; // sentinel: no curve
    this._lifetime[idx] = 0;
    this._trackIdx[idx] = -1;
    this._curves[idx] = null;

    const posAttr = this._geometry.getAttribute('position');
    posAttr.array[idx * 3] = position.x;
    posAttr.array[idx * 3 + 1] = position.y;
    posAttr.array[idx * 3 + 2] = position.z;
    posAttr.needsUpdate = true;

    const sizeAttr = this._geometry.getAttribute('size');
    sizeAttr.array[idx] = PULSE.baseSize * sizeMul * (0.5 + (velocity / 127) * 0.5);
    sizeAttr.needsUpdate = true;

    return idx;
  }

  update(dt) {
    const posAttr = this._geometry.getAttribute('position');
    const alphaAttr = this._geometry.getAttribute('alpha');
    const sizeAttr = this._geometry.getAttribute('size');
    let anyActive = false;

    for (let i = 0; i < this._poolSize; i++) {
      if (!this._active[i]) {
        alphaAttr.array[i] = 0;
        continue;
      }

      this._lifetime[i] += dt;
      if (this._lifetime[i] > PULSE.lifetime) {
        this._active[i] = 0;
        alphaAttr.array[i] = 0;
        continue;
      }

      anyActive = true;
      const lifeFrac = this._lifetime[i] / PULSE.lifetime;
      // Fade: full brightness first 30%, then fade out
      alphaAttr.array[i] = lifeFrac < 0.3 ? 1.0 : 1.0 - ((lifeFrac - 0.3) / 0.7);

      if (this._curves[i]) {
        // Move along curve
        this._progress[i] += this._speed[i] * dt;
        const t = Math.min(this._progress[i], 1);
        const point = this._curves[i].getPointAt(t);
        posAttr.array[i * 3] = point.x;
        posAttr.array[i * 3 + 1] = point.y;
        posAttr.array[i * 3 + 2] = point.z;
      } else {
        // Fixed position: expand slightly (ring effect)
        sizeAttr.array[i] *= 1 + dt * 0.5;
      }
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
  }

  setColor(color) {
    this._material.uniforms.color.value.set(color);
  }

  reset() {
    this._active.fill(0);
    this._progress.fill(0);
    this._lifetime.fill(0);
    const alphaAttr = this._geometry.getAttribute('alpha');
    alphaAttr.array.fill(0);
    alphaAttr.needsUpdate = true;
  }

  _findFree() {
    for (let i = 0; i < this._poolSize; i++) {
      if (!this._active[i]) return i;
    }
    // Pool full — steal oldest (highest lifetime)
    let oldest = 0;
    for (let i = 1; i < this._poolSize; i++) {
      if (this._lifetime[i] > this._lifetime[oldest]) oldest = i;
    }
    return oldest;
  }
}

export class PulsePool {
  constructor(scene) {
    // Engine note pulses — one color uniform, we'll update it per-frame with the
    // dominant track color. For simplicity, use white and let bloom do the coloring.
    this._enginePulses = new PulsePoints(scene, PULSE.enginePoolSize, 0xffffff);
    this._playerPulses = new PulsePoints(scene, PULSE.playerPoolSize, PLAYER_COLOR);
  }

  /** Spawn engine note pulse along a highway. */
  spawnEnginePulse(curve, trackIdx, velocity) {
    // Set color to track color for each spawn
    this._enginePulses.setColor(TRACK_COLOR_ARRAY[trackIdx]);
    this._enginePulses.spawn(curve, trackIdx, velocity);
  }

  /** Spawn player input pulse near camera. */
  spawnPlayerPulse(cameraPosition, velocity) {
    // Spawn slightly in front of camera
    const pos = cameraPosition.clone();
    pos.z -= 3;
    pos.y -= 1;
    pos.x += (Math.random() - 0.5) * 4;
    this._playerPulses.spawnAt(pos, velocity, PULSE.playerSizeMultiplier);
  }

  update(dt) {
    this._enginePulses.update(dt);
    this._playerPulses.update(dt);
  }

  reset() {
    this._enginePulses.reset();
    this._playerPulses.reset();
  }
}
