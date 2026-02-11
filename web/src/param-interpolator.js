/**
 * ParamInterpolator — Smoothly transitions engine parameters over N steps.
 * Ticked every clock step in onClockTick. Phase 4 feeds targets from Opus responses.
 */

export class ParamInterpolator {
  constructor() {
    this._current = {};
    this._target = {};
    this._deltas = {};
    this._stepsRemaining = 0;
    this._totalSteps = 0;
  }

  /** Initialize with current engine parameter values. */
  setCurrent(params) {
    this._current = { ...params };
    this._target = { ...params };
    this._deltas = {};
    this._stepsRemaining = 0;
  }

  /** Set a new target. Computes per-step deltas for smooth interpolation. */
  setTarget(newParams, transitionSteps) {
    this._target = { ...newParams };

    if (transitionSteps <= 0) {
      // Snap immediately
      this._current = { ...newParams };
      this._deltas = {};
      this._stepsRemaining = 0;
      return;
    }

    this._totalSteps = transitionSteps;
    this._stepsRemaining = transitionSteps;
    this._deltas = {};

    for (const key of Object.keys(newParams)) {
      const from = this._current[key];
      if (from !== undefined && typeof from === 'number') {
        this._deltas[key] = (newParams[key] - from) / transitionSteps;
      }
    }
  }

  /** Advance one step. Call every clock tick. */
  tick() {
    if (this._stepsRemaining <= 0) return this._current;

    this._stepsRemaining--;

    if (this._stepsRemaining === 0) {
      // Snap to target on final step to avoid float drift
      this._current = { ...this._target };
      this._deltas = {};
    } else {
      for (const key of Object.keys(this._deltas)) {
        this._current[key] += this._deltas[key];
      }
    }

    return this._current;
  }

  /** Returns a copy of the current interpolated parameters. */
  get current() {
    return { ...this._current };
  }

  get isTransitioning() {
    return this._stepsRemaining > 0;
  }
}
