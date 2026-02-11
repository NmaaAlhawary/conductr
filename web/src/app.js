/**
 * App — Entry point. Wires engine, MIDI output, clock worker, and UI together.
 */

import { EngineBridge } from './engine-bridge.js';
import { MidiOutput } from './midi-output.js';
import { initUI, updateGrid, updatePlayhead, setStatus, populatePorts, enableTransport } from './ui.js';

// MIDI channel map: Drums=9(ch10), Bass=0(ch1), Melody=1(ch2), Harmony=2(ch3)
const CHANNEL_MAP = [9, 0, 1, 2];

const engine = new EngineBridge();
const midi = new MidiOutput();
let clockWorker = null;
let playing = false;
let currentBpm = 120;
let lastBarCount = 0;

async function main() {
  initUI();
  setStatus('Initializing...');

  // Init MIDI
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

  // Wire UI events
  document.getElementById('midi-port').addEventListener('change', (e) => {
    midi.selectPort(e.target.value);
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
  updatePlayhead(-1); // clear playhead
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
    // Engine uses internal channel assignments; map track channel to MIDI channel
    // Channel in event comes from the pattern's channel field set by generators:
    //   drums=9, bass=0, melody=1, harmony=2
    midi.sendNoteOn(ev.channel, ev.note, ev.velocity);
    const durationMs = Math.max(ev.duration * stepMs, stepMs * 0.8);
    midi.scheduleNoteOff(ev.channel, ev.note, durationMs);
  }

  // Update playhead
  updatePlayhead(step);

  // Refresh grid patterns at bar boundaries
  if (barCount !== lastBarCount) {
    lastBarCount = barCount;
    refreshAllGrids();
  }
}

function refreshAllGrids() {
  for (let t = 0; t < 4; t++) {
    const pattern = engine.getTrackPattern(t);
    updateGrid(t, pattern);
  }
}

main();
