/**
 * HighwaySystem — 4 neon spline highways through the city, one per track.
 * Each highway is a TubeGeometry with emissive material whose brightness
 * scales with track energy.
 */

import * as THREE from 'three';
import { HIGHWAY_PATHS, TRACK_COLOR_ARRAY } from './constants.js';

const TUBE_RADIUS = 0.15;
const TUBE_SEGMENTS = 100;
const TUBE_RADIAL = 6;

export class HighwaySystem {
  constructor(scene) {
    this._group = new THREE.Group();
    this._group.name = 'HighwayGroup';
    scene.add(this._group);

    this._curves = [];
    this._materials = [];
    this._baseColors = [];
    this._energy = [0.3, 0.3, 0.3, 0.3];

    for (let i = 0; i < 4; i++) {
      const points = HIGHWAY_PATHS[i].map(p => new THREE.Vector3(...p));
      const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
      this._curves.push(curve);

      const baseColor = new THREE.Color(TRACK_COLOR_ARRAY[i]);
      this._baseColors.push(baseColor);

      const mat = new THREE.MeshBasicMaterial({
        color: baseColor.clone().multiplyScalar(0.3),
        transparent: true,
        opacity: 0.8,
      });
      this._materials.push(mat);

      const geo = new THREE.TubeGeometry(curve, TUBE_SEGMENTS, TUBE_RADIUS, TUBE_RADIAL, false);
      const mesh = new THREE.Mesh(geo, mat);
      this._group.add(mesh);
    }
  }

  /** Get spline curve for a track index (0-3). */
  getCurve(trackIdx) {
    return this._curves[trackIdx];
  }

  /** Set energy level for a track (0-1 range). Adjusts highway brightness. */
  setEnergy(trackIdx, energy) {
    this._energy[trackIdx] = Math.max(0, Math.min(1, energy));
  }

  update(dt) {
    for (let i = 0; i < 4; i++) {
      const brightness = 0.3 + this._energy[i] * 0.7;
      this._materials[i].color.copy(this._baseColors[i]).multiplyScalar(brightness);
    }
  }

  reset() {
    this._energy = [0.3, 0.3, 0.3, 0.3];
  }
}
