/**
 * EngineBridge — JS wrapper around the libgenseq WASM module.
 *
 * Loads the Emscripten module, allocates the Genseq struct in WASM memory,
 * and provides JS methods that map to the C API.
 */

const EVENT_SIZE = 6; // GenseqEvent: note, velocity, channel, step, duration, flags

export class EngineBridge {
  constructor() {
    this._module = null;
    this._ptr = 0;       // pointer to Genseq struct in WASM heap
    this._countPtr = 0;  // pointer to uint8_t for event count output
  }

  async init(seed = 42) {
    // createGenseqModule is loaded globally via <script src="/wasm/genseq.js">
    this._module = await window.createGenseqModule();
    const m = this._module;

    // Allocate Genseq struct
    const size = m._genseq_sizeof();
    this._ptr = m._malloc(size);
    if (!this._ptr) throw new Error('Failed to allocate Genseq struct');

    // Allocate uint8_t for event count
    this._countPtr = m._malloc(1);
    if (!this._countPtr) throw new Error('Failed to allocate count pointer');

    m._genseq_init(this._ptr, seed);
  }

  /** Advance one step. Returns array of GenseqEvent objects for this step. */
  tick() {
    const m = this._module;
    const count = m._genseq_tick(this._ptr);
    if (count === 0) return [];

    const eventsPtr = m._genseq_get_events(this._ptr, this._countPtr);
    const heap = m.HEAPU8;
    const events = [];

    for (let i = 0; i < count; i++) {
      const base = eventsPtr + i * EVENT_SIZE;
      events.push({
        note: heap[base],
        velocity: heap[base + 1],
        channel: heap[base + 2],
        step: heap[base + 3],
        duration: heap[base + 4],
        flags: heap[base + 5],
      });
    }

    return events;
  }

  /** Get the full pattern for a track (0-3). Returns array of 16 event objects. */
  getTrackPattern(track) {
    const m = this._module;
    const pattern = [];

    for (let step = 0; step < 16; step++) {
      const ptr = m._genseq_get_track_event(this._ptr, track, step);
      if (ptr) {
        const heap = m.HEAPU8;
        pattern.push({
          note: heap[ptr],
          velocity: heap[ptr + 1],
          channel: heap[ptr + 2],
          step: heap[ptr + 3],
          duration: heap[ptr + 4],
          flags: heap[ptr + 5],
        });
      } else {
        pattern.push({ note: 0, velocity: 0, channel: 0, step, duration: 0, flags: 0 });
      }
    }

    return pattern;
  }

  getStep() {
    return this._module._genseq_get_step(this._ptr);
  }

  getBarCount() {
    return this._module._genseq_get_bar_count(this._ptr);
  }

  start() {
    this._module._genseq_start(this._ptr);
  }

  stop() {
    this._module._genseq_stop(this._ptr);
  }

  continue() {
    this._module._genseq_continue(this._ptr);
  }

  setPosition(step, bar) {
    this._module._genseq_set_position(this._ptr, step, bar);
  }

  setBpm(bpm) {
    this._module._genseq_set_bpm(this._ptr, bpm);
  }

  setScale(root, scaleMask) {
    this._module._genseq_set_scale(this._ptr, root, scaleMask);
  }

  setSeed(seed) {
    this._module._genseq_set_seed(this._ptr, seed);
  }

  regenerate(trackMask = 0x0F) {
    this._module._genseq_regenerate(this._ptr, trackMask);
  }

  feedNote(note, velocity) {
    this._module._genseq_feed_note(this._ptr, note, velocity);
  }

  setSwing(amount) {
    this._module._genseq_set_swing(this._ptr, amount);
  }

  lockPattern(trackMask) {
    this._module._genseq_lock_pattern(this._ptr, trackMask);
  }

  unlockPattern(trackMask) {
    this._module._genseq_unlock_pattern(this._ptr, trackMask);
  }

  drumParams() {
    return this._module._genseq_drum_params(this._ptr);
  }

  bassParams() {
    return this._module._genseq_bass_params(this._ptr);
  }

  melodyParams() {
    return this._module._genseq_melody_params(this._ptr);
  }

  harmonyParams() {
    return this._module._genseq_harmony_params(this._ptr);
  }

  destroy() {
    if (this._module && this._ptr) {
      this._module._free(this._ptr);
      this._module._free(this._countPtr);
      this._ptr = 0;
      this._countPtr = 0;
    }
  }
}
