/**
 * CityScene — procedural cyberpunk city: ground, neon grid, instanced buildings,
 * neon window strips, fog.
 */

import * as THREE from 'three';
import { CITY, TRACK_COLOR_ARRAY } from './constants.js';

export class CityScene {
  constructor(scene) {
    this._scene = scene;
    this._group = new THREE.Group();
    this._group.name = 'CityGroup';
    scene.add(this._group);

    this._buildGround();
    this._buildGrid();
    this._buildBuildings();
    this._buildWindowStrips();
  }

  _buildGround() {
    const geo = new THREE.PlaneGeometry(CITY.groundSize, CITY.groundSize);
    const mat = new THREE.MeshBasicMaterial({ color: 0x0a0a18 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.01;
    this._group.add(mesh);
  }

  _buildGrid() {
    const half = CITY.groundSize / 2;
    const positions = [];
    for (let i = -half; i <= half; i += CITY.gridSpacing) {
      // X lines
      positions.push(-half, 0.01, i, half, 0.01, i);
      // Z lines
      positions.push(i, 0.01, -half, i, 0.01, half);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0x1a1a3e, transparent: true, opacity: 0.3 });
    this._group.add(new THREE.LineSegments(geo, mat));
  }

  _buildBuildings() {
    const rng = this._seededRng(42);

    // 3 tiers of buildings
    const tiers = [
      { count: 50, geo: new THREE.BoxGeometry(1, 1, 1), heightRange: CITY.shortHeight, widthRange: [1, 2.5] },
      { count: 45, geo: new THREE.BoxGeometry(1, 1, 1), heightRange: CITY.medHeight, widthRange: [0.8, 2] },
      { count: 25, geo: new THREE.BoxGeometry(1, 1, 1), heightRange: CITY.tallHeight, widthRange: [0.6, 1.5] },
    ];

    const color = new THREE.Color();
    const mat = new THREE.MeshLambertMaterial({ color: 0x0e0e1a });
    const dummy = new THREE.Object3D();

    for (const tier of tiers) {
      const mesh = new THREE.InstancedMesh(tier.geo, mat, tier.count);
      for (let i = 0; i < tier.count; i++) {
        const x = (rng() - 0.5) * CITY.buildingSpread * 2;
        const z = (rng() - 0.5) * CITY.buildingSpread * 2;

        // Avoid blocking center where highways are
        if (Math.abs(x) < 3 && Math.abs(z) < 3) continue;

        const w = tier.widthRange[0] + rng() * (tier.widthRange[1] - tier.widthRange[0]);
        const h = tier.heightRange[0] + rng() * (tier.heightRange[1] - tier.heightRange[0]);
        const d = tier.widthRange[0] + rng() * (tier.widthRange[1] - tier.widthRange[0]);

        dummy.position.set(x, h / 2, z);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        // Slight color variation
        const shade = 0.03 + rng() * 0.06;
        color.setRGB(shade, shade, shade + 0.02);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this._group.add(mesh);
    }
  }

  _buildWindowStrips() {
    const rng = this._seededRng(77);
    const geo = new THREE.PlaneGeometry(1, 1);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, CITY.windowStripCount);

    for (let i = 0; i < CITY.windowStripCount; i++) {
      const x = (rng() - 0.5) * CITY.buildingSpread * 2;
      const z = (rng() - 0.5) * CITY.buildingSpread * 2;

      if (Math.abs(x) < 3 && Math.abs(z) < 3) continue;

      const y = 1 + rng() * 16;
      const w = 0.2 + rng() * 0.8;
      const h = 0.05 + rng() * 0.15;

      dummy.position.set(x, y, z);
      dummy.scale.set(w, h, 1);
      // Face random direction
      dummy.rotation.y = Math.floor(rng() * 4) * Math.PI / 2;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Pick a track color for neon windows
      const trackColor = TRACK_COLOR_ARRAY[Math.floor(rng() * 4)];
      color.set(trackColor);
      // Vary brightness slightly
      const bright = 0.4 + rng() * 0.6;
      color.multiplyScalar(bright);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this._group.add(mesh);
  }

  _seededRng(seed) {
    let s = seed;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }
}
