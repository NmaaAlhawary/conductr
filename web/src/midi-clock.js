/**
 * MidiClock — MIDI clock slave module.
 *
 * Receives MIDI clock ticks (0xF8) to derive step timing and BPM,
 * and responds to Start (0xFA), Stop (0xFC), Continue (0xFB),
 * and Song Position Pointer (0xF2) messages.
 *
 * 24 PPQN standard: 6 ticks = 1 sixteenth note step.
 */

const TICKS_PER_STEP = 6;       // 24 PPQN / 4 subdivisions per beat
const BPM_WINDOW_SIZE = 24;     // 1 beat of ticks for stable BPM averaging
const CLOCK_TIMEOUT_MS = 2000;  // 2 seconds before declaring clock lost
const STEPS_PER_BEAT = 4;       // 16th notes per quarter note

export class MidiClock {
  constructor({ onStep, onStart, onStop, onContinue, onBpmChange, onPositionChange, onClockDetected, onClockLost }) {
    this._onStep = onStep;
    this._onStart = onStart;
    this._onStop = onStop;
    this._onContinue = onContinue;
    this._onBpmChange = onBpmChange;
    this._onPositionChange = onPositionChange;
    this._onClockDetected = onClockDetected;
    this._onClockLost = onClockLost;

    this._enabled = false;
    this._clockActive = false;
    this._tickCount = 0;
    this._bpm = 0;

    // Rolling window of tick timestamps for BPM calculation
    this._tickTimes = [];

    // Timeout for clock detection
    this._timeoutId = null;
  }

  /** Process a raw MIDI message event. Called from MidiInput's onRawMessage. */
  handleMessage(e) {
    if (!this._enabled) return;

    const status = e.data[0];

    switch (status) {
      case 0xF8: // Timing Clock
        this._onClockTick(e.timeStamp || performance.now());
        break;

      case 0xFA: // Start
        this._tickCount = 0;
        this._onStart();
        break;

      case 0xFB: // Continue
        // Don't reset tick counter — resume from current position
        this._onContinue();
        break;

      case 0xFC: // Stop
        this._onStop();
        break;

      case 0xF2: // Song Position Pointer
        this._onSongPosition(e.data[1], e.data[2]);
        break;
    }
  }

  _onClockTick(timestamp) {
    // Auto-detect: first tick means external clock is present
    if (!this._clockActive) {
      this._clockActive = true;
      this._onClockDetected();
    }

    // Reset timeout
    this._resetTimeout();

    // Record timestamp for BPM calculation
    this._tickTimes.push(timestamp);
    if (this._tickTimes.length > BPM_WINDOW_SIZE) {
      this._tickTimes.shift();
    }

    // BPM estimation from rolling window
    if (this._tickTimes.length >= 2) {
      const span = this._tickTimes[this._tickTimes.length - 1] - this._tickTimes[0];
      const avgTickMs = span / (this._tickTimes.length - 1);
      const newBpm = Math.round(60000 / (avgTickMs * 24));

      if (newBpm !== this._bpm && newBpm > 20 && newBpm < 400) {
        this._bpm = newBpm;
        this._onBpmChange(newBpm);
      }
    }

    // Count ticks — fire step every TICKS_PER_STEP
    this._tickCount++;
    if (this._tickCount >= TICKS_PER_STEP) {
      this._tickCount = 0;
      this._onStep();
    }
  }

  _onSongPosition(lsb, msb) {
    // 14-bit value: number of MIDI beats (1 beat = 6 MIDI clocks = 1 sixteenth note)
    const midiBeats = (msb << 7) | lsb;

    // Convert to step and bar (assuming 16 steps per bar)
    const stepsPerBar = 16;
    const step = midiBeats % stepsPerBar;
    const bar = Math.floor(midiBeats / stepsPerBar);

    // Reset tick counter so next tick starts fresh for the new position
    this._tickCount = 0;

    this._onPositionChange(step, bar);
  }

  _resetTimeout() {
    if (this._timeoutId !== null) {
      clearTimeout(this._timeoutId);
    }
    this._timeoutId = setTimeout(() => {
      if (this._clockActive) {
        this._clockActive = false;
        this._bpm = 0;
        this._tickTimes = [];
        this._onClockLost();
      }
    }, CLOCK_TIMEOUT_MS);
  }

  enable() {
    this._enabled = true;
    this._resetTimeout();
  }

  disable() {
    this._enabled = false;
    if (this._timeoutId !== null) {
      clearTimeout(this._timeoutId);
      this._timeoutId = null;
    }
    if (this._clockActive) {
      this._clockActive = false;
      this._bpm = 0;
      this._tickTimes = [];
    }
  }

  get isClockActive() {
    return this._clockActive;
  }

  get bpm() {
    return this._bpm;
  }
}
