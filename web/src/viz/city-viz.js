/**
 * CityViz — top-level orchestrator.
 * Creates renderer, scene, camera, post-processing (bloom), animate loop.
 * Delegates to CityScene, HighwaySystem, PulsePool, Atmosphere, MoodCamera.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

import { MOOD_PRESETS } from './constants.js';
import { CityScene } from './city-scene.js';
import { HighwaySystem } from './highway-system.js';
import { PulsePool } from './pulse-pool.js';
import { Atmosphere } from './atmosphere.js';
import { MoodCamera } from './mood-camera.js';

export class CityViz {
  constructor(canvas) {
    this._canvas = canvas;
    this._running = false;
    this._clock = new THREE.Clock();

    // Renderer
    this._renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
    });
    this._renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this._renderer.setSize(window.innerWidth, window.innerHeight);
    this._renderer.toneMapping = THREE.ReinhardToneMapping;
    this._renderer.toneMappingExposure = 1.2;

    // Scene
    this._scene = new THREE.Scene();
    const defaults = MOOD_PRESETS.default;
    this._scene.fog = new THREE.FogExp2(defaults.fogColor, defaults.fogDensity);
    this._scene.background = new THREE.Color(defaults.fogColor);

    // Camera
    this._camera = new THREE.PerspectiveCamera(
      defaults.fov,
      window.innerWidth / window.innerHeight,
      0.1,
      200,
    );
    this._camera.position.set(...defaults.cameraPos);
    this._camera.lookAt(new THREE.Vector3(...defaults.cameraLookAt));

    // Lights
    this._ambientLight = new THREE.AmbientLight(defaults.ambientColor, defaults.ambientIntensity);
    this._scene.add(this._ambientLight);

    const dirLight = new THREE.DirectionalLight(0x444466, 0.3);
    dirLight.position.set(10, 20, 10);
    this._scene.add(dirLight);

    // Post-processing
    this._composer = new EffectComposer(this._renderer);
    this._composer.addPass(new RenderPass(this._scene, this._camera));

    this._bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      defaults.bloomStrength, // strength
      0.4,                    // radius
      0.85,                   // threshold
    );
    this._composer.addPass(this._bloomPass);

    // Sub-systems
    this._cityScene = new CityScene(this._scene);
    this._highways = new HighwaySystem(this._scene);
    this._pulses = new PulsePool(this._scene);
    this._atmosphere = new Atmosphere(this._scene, this._ambientLight, this._bloomPass);
    this._moodCamera = new MoodCamera(this._camera);

    // Resize handler
    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
  }

  /** Start the render loop. */
  start() {
    if (this._running) return;
    this._running = true;
    this._clock.start();
    this._animate();
  }

  /** Public API: get highway system for event bridge. */
  get highways() { return this._highways; }
  get pulses() { return this._pulses; }
  get atmosphere() { return this._atmosphere; }
  get moodCamera() { return this._moodCamera; }
  get camera() { return this._camera; }

  /** Reset all visual state (on playback stop). */
  reset() {
    this._pulses.reset();
    this._highways.reset();
    this._atmosphere.reset();
    this._moodCamera.reset();
  }

  _animate() {
    if (!this._running) return;
    requestAnimationFrame(() => this._animate());

    const dt = this._clock.getDelta();

    this._highways.update(dt);
    this._pulses.update(dt);
    this._atmosphere.update(dt);
    this._moodCamera.update(dt);

    this._composer.render();
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this._camera.aspect = w / h;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(w, h);
    this._composer.setSize(w, h);
  }

  dispose() {
    this._running = false;
    window.removeEventListener('resize', this._onResize);
    this._renderer.dispose();
  }
}
