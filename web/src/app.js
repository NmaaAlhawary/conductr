/**
 * App — Entry point. Wires engine, MIDI I/O, clock worker, input, analyzer, and UI together.
 */

import { EngineBridge } from './engine-bridge.js';
import { MidiOutput } from './midi-output.js';
import { MidiInput } from './midi-input.js';
import { InputPads } from './input-pads.js';
import { PerformanceAnalyzer } from './performance-analyzer.js';
import { ParamInterpolator } from './param-interpolator.js';
import {
  initUI, updateGrid, updatePlayhead, setStatus, populatePorts, enableTransport,
  populateInputPorts, setIntent, setSuggestion, setLockState, setInputMode,
} from './ui.js';

// MIDI channel map: Drums=9(ch10), Bass=0(ch1), Melody=1(ch2), Harmony=2(ch3)
const CHANNEL_MAP = [9, 0, 1, 2];
const USER_CHANNEL = 4; // ch5 for user input echo

const engine = new EngineBridge();
const midi = new MidiOutput();
const analyzer = new PerformanceAnalyzer();
const interpolator = new ParamInterpolator();

let clockWorker = null;
let playing = false;
let currentBpm = 120;
let lastBarCount = 0;
let inputMode = 'pads'; // 'pads' or 'midi'
let locked = false;

let inputPads = null;
let midiInput = null;

// --- Note routing callbacks ---

function handleNoteOn(note, velocity) {
  engine.feedNote(note, velocity);
  analyzer.recordNote(note, velocity, performance.now());
  midi.sendNoteOn(USER_CHANNEL, note, velocity);
}

function handleNoteOff(note) {
  midi.sendNoteOff(USER_CHANNEL, note);
}

// --- Main ---

async function main() {
  initUI();
  setStatus('Initializing...');

  // Init MIDI output
  try {
    const ports = await midi.init();
    populatePorts(ports);
    if (ports.length > 0) {
      midi.selectPort(ports[0].id);
      document.getElementById('midi-port').value = ports[0].id;
    }
  } catch (err) {
    setStatus('MIDI not available: ' + err.message);
    console.error('MIDI init failed:', err);
  }

  // Init engine (WASM)
  try {
    const seed = parseInt(document.getElementById('input-seed').value) || 42;
    await engine.init(seed);
    setStatus('Ready');
    enableTransport(true);
  } catch (err) {
    setStatus('WASM load failed: ' + err.message);
    console.error('Engine init failed:', err);
    return;
  }

  // Refresh grid with initial patterns
  refreshAllGrids();

  // Init input pads
  inputPads = new InputPads({ onNoteOn: handleNoteOn, onNoteOff: handleNoteOff });
  inputPads.buildUI(document.getElementById('pad-container'));
  inputPads.attachKeyboard();

  // Init MIDI input (reuses MIDIAccess from output)
  midiInput = new MidiInput({ onNoteOn: handleNoteOn, onNoteOff: handleNoteOff });
  if (midi.access) {
    midiInput.init(midi.access);
    const inputPorts = midiInput.getPorts();
    populateInputPorts(inputPorts);
  }
  midiInput.disable(); // pads mode is default

  // Init interpolator with default params
  interpolator.setCurrent({
    melody_density: 6,
    melody_complexity: 5,
    melody_range_high: 84,
    melody_phrase_length: 8,
    bass_template: 0,
    bass_movement: 3,
    bass_density: 4,
    drum_density: 8,
    swing: 0,
  });

  // --- Wire UI events ---

  document.getElementById('midi-port').addEventListener('change', (e) => {
    midi.selectPort(e.target.value);
  });

  document.getElementById('midi-input-port').addEventListener('change', (e) => {
    midiInput.selectPort(e.target.value);
  });

  document.getElementById('btn-play').addEventListener('click', startPlayback);
  document.getElementById('btn-stop').addEventListener('click', stopPlayback);

  document.getElementById('input-bpm').addEventListener('change', (e) => {
    currentBpm = parseInt(e.target.value) || 120;
    engine.setBpm(currentBpm);
    if (clockWorker) {
      clockWorker.postMessage({ type: 'setBpm', bpm: currentBpm });
    }
  });

  document.getElementById('input-seed').addEventListener('change', (e) => {
    const seed = parseInt(e.target.value) || 42;
    engine.setSeed(seed);
    engine.regenerate(0x0F);
    if (!playing) refreshAllGrids();
  });

  // Swing slider
  document.getElementById('input-swing').addEventListener('input', (e) => {
    const value = parseInt(e.target.value) || 0;
    engine.setSwing(value);
  });

  // Lock button
  document.getElementById('btn-lock').addEventListener('click', () => {
    locked = !locked;
    setLockState(locked);
    if (locked) {
      engine.lockPattern(0x0F);
    } else {
      engine.unlockPattern(0x0F);
    }
  });

  // Input mode toggle
  document.getElementById('btn-mode-pads').addEventListener('click', () => {
    if (inputMode === 'pads') return;
    inputMode = 'pads';
    setInputMode('pads');
    inputPads.enable();
    midiInput.disable();
  });

  document.getElementById('btn-mode-midi').addEventListener('click', () => {
    if (inputMode === 'midi') return;
    inputMode = 'midi';
    setInputMode('midi');
    inputPads.disable();
    midiInput.enable();
  });
}

function startPlayback() {
  if (playing) return;
  playing = true;
  lastBarCount = 0;

  engine.setBpm(currentBpm);
  engine.start();

  clockWorker = new Worker(new URL('./clock-worker.js', import.meta.url));
  clockWorker.onmessage = onClockTick;
  clockWorker.postMessage({ type: 'start', bpm: currentBpm });

  setStatus('Playing');
}

function stopPlayback() {
  if (!playing) return;
  playing = false;

  if (clockWorker) {
    clockWorker.postMessage({ type: 'stop' });
    clockWorker.terminate();
    clockWorker = null;
  }

  engine.stop();
  midi.allNotesOff();
  updatePlayhead(-1);
  setStatus('Stopped');
}

function onClockTick() {
  const events = engine.tick();
  const step = engine.getStep();
  const barCount = engine.getBarCount();

  // Convert step duration to ms: one 16th note = 60000 / bpm / 4
  const stepMs = 60000 / currentBpm / 4;

  // Send MIDI for each event
  for (const ev of events) {
    midi.sendNoteOn(ev.channel, ev.note, ev.velocity);
    const durationMs = Math.max(ev.duration * stepMs, stepMs * 0.8);
    midi.scheduleNoteOff(ev.channel, ev.note, durationMs);
  }

  // Update playhead
  updatePlayhead(step);

  // Tick interpolator
  if (interpolator.isTransitioning) {
    const params = interpolator.tick();
    applyParamsToEngine(params);
  }

  // Refresh grid patterns at bar boundaries
  if (barCount !== lastBarCount) {
    lastBarCount = barCount;
    refreshAllGrids();

    // Log analyzer output every 4 bars (Phase 4 will send to Opus)
    if (barCount % 4 === 0) {
      const metrics = analyzer.analyze();
      console.log('[Analyzer] bar', barCount, metrics);
    }
  }
}

/** Write interpolated params to engine WASM memory at known struct offsets. */
function applyParamsToEngine(params) {
  const m = engine._module;
  if (!m) return;

  // Melody: ptr+0=density, +1=complexity, +3=range_high, +4=phrase_length
  const melPtr = engine.melodyParams();
  if (melPtr) {
    if (params.melody_density !== undefined) m.HEAPU8[melPtr] = Math.round(params.melody_density);
    if (params.melody_complexity !== undefined) m.HEAPU8[melPtr + 1] = Math.round(params.melody_complexity);
    if (params.melody_range_high !== undefined) m.HEAPU8[melPtr + 3] = Math.round(params.melody_range_high);
    if (params.melody_phrase_length !== undefined) m.HEAPU8[melPtr + 4] = Math.round(params.melody_phrase_length);
  }

  // Bass: ptr+0=template, +1=movement, +2=density
  const bassPtr = engine.bassParams();
  if (bassPtr) {
    if (params.bass_template !== undefined) m.HEAPU8[bassPtr] = Math.round(params.bass_template);
    if (params.bass_movement !== undefined) m.HEAPU8[bassPtr + 1] = Math.round(params.bass_movement);
    if (params.bass_density !== undefined) m.HEAPU8[bassPtr + 2] = Math.round(params.bass_density);
  }

  // Drums: ptr+25=density (4 layers * 6 bytes + num_layers)
  const drumPtr = engine.drumParams();
  if (drumPtr) {
    if (params.drum_density !== undefined) m.HEAPU8[drumPtr + 25] = Math.round(params.drum_density);
  }

  // Swing
  if (params.swing !== undefined) {
    engine.setSwing(Math.round(params.swing));
  }

  // Regenerate all tracks with new params
  engine.regenerate(0x0F);
}

function refreshAllGrids() {
  for (let t = 0; t < 4; t++) {
    const pattern = engine.getTrackPattern(t);
    updateGrid(t, pattern);
  }
}

main();
