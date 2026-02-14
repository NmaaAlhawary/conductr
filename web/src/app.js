/**
 * App — Entry point. Wires engine, MIDI I/O, clock worker, input, analyzer,
 * musical director, and UI together.
 */

import { EngineBridge } from './engine-bridge.js';
import { MidiOutput } from './midi-output.js';
import { MidiInput } from './midi-input.js';
import { MidiClock } from './midi-clock.js';
import { InputPads } from './input-pads.js';
import { InputVoice } from './input-voice.js';
import { PerformanceAnalyzer } from './performance-analyzer.js';
import { ParamInterpolator } from './param-interpolator.js';
import { MusicalDirector } from './musical-director.js';
import { fallbackDirector } from './fallback-director.js';
import { getScaleMask, NOTE_NAMES } from './scale-map.js';
import { ArcKnob } from './knob.js';
import {
  initUI, updateGrid, updatePlayhead, setStatus, populatePorts, enableTransport,
  populateInputPorts, setIntent, setSuggestion, setLockState, setInputMode,
  setCommandEnabled, setDirectorStatus, initToasts, showToast,
  setVoiceState, setVoiceTranscript, setVoiceEnabled, setSyncIndicator,
  populateClockPorts, showClockPort,
} from './ui.js';
import { CityViz } from './viz/city-viz.js';
import { EventBridge } from './viz/event-bridge.js';

// MIDI channel map: Drums=9(ch10), Bass=0(ch1), Melody=1(ch2), Harmony=2(ch3)
const CHANNEL_MAP = [9, 0, 1, 2];
const USER_CHANNEL = 4; // ch5 for user input echo

// MIDI CC assignments
const CC_SEED = 19;
const CC_SWING = 16;

// 128 preset seeds via xorshift32 from fixed state
const PRESET_SEEDS = (() => {
  const seeds = [];
  let s = 0x12345678;
  for (let i = 0; i < 128; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    seeds.push(s >>> 0);
  }
  return seeds;
})();

// Transition name → interpolation steps
const TRANSITION_STEPS = {
  immediate: 0,
  gradual_2bars: 32,
  gradual_4bars: 64,
};

const engine = new EngineBridge();
const midi = new MidiOutput();
const analyzer = new PerformanceAnalyzer();
const interpolator = new ParamInterpolator();
const director = new MusicalDirector();

let clockWorker = null;
let playing = false;
let currentBpm = 120;
let lastBarCount = 0;
let inputMode = 'pads'; // 'pads' or 'midi'
let locked = false;
let barsSinceParamChange = 0;
let currentRoot = 0; // C

// Sync mode state
let syncMode = 'internal'; // 'internal' | 'auto' | 'external'
let externalClockActive = false;

// Track mute state: [drums, bass, melody, harmony]
let trackMute = [false, false, false, false];

// Melody ducking state
let melodyDucked = false;
let duckGraceBars = 0;

// Listen-first (lead-in) state
let leadInBars = 2;
let listenPhaseActive = false;
let listenBarsElapsed = 0;
let listenPlayerNoteCount = 0;
let stagedEntryPhase = 0; // 0=inactive, 1=drums only, 2=drums+bass, 3+=all

// Reactive energy detection state
let previousBarAnalysis = null;
let barsSinceReactiveCall = 999;
const REACTIVE_COOLDOWN_BARS = 2;

let inputPads = null;
let midiInput = null;
let inputVoice = null;
let midiClock = null;
let clockPort = null; // dedicated MIDI input port for clock/sync messages
let seedKnob = null;
let swingKnob = null;

// 3D visualization
let cityViz = null;
let eventBridge = null;

// --- Note routing callbacks ---

function handleNoteOn(note, velocity) {
  engine.feedNote(note, velocity);
  analyzer.recordNote(note, velocity, performance.now());
  midi.sendNoteOn(USER_CHANNEL, note, velocity);
  if (listenPhaseActive) listenPlayerNoteCount++;
  if (eventBridge) eventBridge.onPlayerNote(note, velocity);
}

function handleNoteOff(note) {
  analyzer.recordNoteOff(note);
  midi.sendNoteOff(USER_CHANNEL, note);
}

function handleControlChange(cc, value) {
  if (cc === CC_SEED && seedKnob) {
    seedKnob.setValue(value);
    engine.setSeed(PRESET_SEEDS[value]);
    engine.regenerate(0x0F);
    if (!playing) refreshAllGrids();
  } else if (cc === CC_SWING && swingKnob) {
    swingKnob.setValue(value);
    engine.setSwing(value);
  }
}

// --- Director helpers ---

/** Apply a director response (from Opus or fallback) to the engine. */
function applyDirectorResponse(response) {
  if (!response) return;

  const steps = TRANSITION_STEPS[response.transition] ?? 32;
  interpolator.setTarget(response.params, steps);
  barsSinceParamChange = 0;

  if (response.musical_intent) setIntent(response.musical_intent);
  if (response.suggestion) setSuggestion(response.suggestion);
  if (eventBridge) eventBridge.onDirectorResponse(response);
}

/** Send a text command to the director. */
async function sendCommand(text) {
  if (!text.trim()) return;

  const metrics = analyzer.analyze();
  const input = director.buildCommandInput(text, interpolator.current, metrics);

  setDirectorStatus('Thinking...');
  let response = await director.getDirection(input);

  if (!response) {
    // Opus unavailable or pending — use fallback
    response = fallbackDirector(metrics, interpolator.current);
    showToast('Using fallback director', 'info');
  }

  setDirectorStatus('');
  applyDirectorResponse(response);
}

// --- Listen-first helpers ---

function initListenPhase() {
  if (leadInBars <= 0) {
    listenPhaseActive = false;
    stagedEntryPhase = 0;
    return;
  }
  listenPhaseActive = true;
  listenBarsElapsed = 0;
  listenPlayerNoteCount = 0;
  stagedEntryPhase = 0;
  setStatus('Listening 0/' + leadInBars);
}

function endListenPhase() {
  listenPhaseActive = false;
  stagedEntryPhase = 1; // start staged entry: drums first
  setStatus('Playing');
  showToast('Band entering...', 'info');
  triggerListenEndDirectorCall();
}

function triggerListenEndDirectorCall() {
  const metrics = analyzer.analyze();
  const input = {
    ...director.buildPerformanceInput(
      metrics, interpolator.current, lastBarCount, barsSinceParamChange,
    ),
    context: 'listen_phase_complete',
    listen_bars: leadInBars,
    player_notes_during_listen: listenPlayerNoteCount,
  };

  setDirectorStatus('Thinking...');
  director.getDirection(input).then((response) => {
    setDirectorStatus('');
    if (response) {
      applyDirectorResponse(response);
    } else {
      const fb = fallbackDirector(metrics, interpolator.current);
      applyDirectorResponse(fb);
    }
  }).catch(() => {
    setDirectorStatus('');
    const fb = fallbackDirector(analyzer.analyze(), interpolator.current);
    applyDirectorResponse(fb);
  });
}

/** Returns true if a track should be allowed to output MIDI during staged entry. */
function isTrackAllowed(trackIdx) {
  if (stagedEntryPhase === 0) return true; // no staged entry active
  if (stagedEntryPhase >= 3) return true;  // all tracks allowed
  if (stagedEntryPhase >= 1 && trackIdx === 0) return true; // drums
  if (stagedEntryPhase >= 2 && trackIdx === 1) return true; // bass
  return false;
}

function resetListenState() {
  listenPhaseActive = false;
  listenBarsElapsed = 0;
  listenPlayerNoteCount = 0;
  stagedEntryPhase = 0;
  previousBarAnalysis = null;
  barsSinceReactiveCall = 999;
}

// --- Reactive energy detection ---

function detectSignificantChange(prev, curr) {
  if (!prev || !curr) return null;
  const deltas = {};
  let significant = false;

  // Velocity shift
  const velDelta = curr.avg_velocity - prev.avg_velocity;
  if (Math.abs(velDelta) > 30) {
    deltas.velocity_shift = velDelta;
    significant = true;
  }

  // Density shift
  const densDelta = curr.notes_per_second - prev.notes_per_second;
  if (Math.abs(densDelta) > 2) {
    deltas.density_shift = densDelta;
    significant = true;
  }

  // Key change (both need reasonable confidence)
  if (prev.key_confidence > 0.3 && curr.key_confidence > 0.3) {
    if (prev.detected_root !== curr.detected_root ||
        prev.detected_scale !== curr.detected_scale) {
      deltas.key_change = {
        from: { root: prev.detected_root_name, scale: prev.detected_scale },
        to: { root: curr.detected_root_name, scale: curr.detected_scale },
      };
      significant = true;
    }
  }

  // Silence ↔ activity transition
  const prevSilent = prev.silence_ratio > 0.8;
  const currSilent = curr.silence_ratio > 0.8;
  const prevActive = prev.silence_ratio < 0.4;
  const currActive = curr.silence_ratio < 0.4;
  if ((prevSilent && currActive) || (prevActive && currSilent)) {
    deltas.activity_transition = prevSilent ? 'silence_to_active' : 'active_to_silence';
    significant = true;
  }

  return significant ? deltas : null;
}

function reactiveDirectorCall(barCount, deltas) {
  const metrics = analyzer.analyze();
  const input = {
    ...director.buildPerformanceInput(
      metrics, interpolator.current, barCount, barsSinceParamChange,
    ),
    context: 'reactive_change',
    significant_change: deltas,
  };

  setDirectorStatus('Reacting...');
  director.getDirection(input).then((response) => {
    setDirectorStatus('');
    if (response) {
      applyDirectorResponse(response);
    } else {
      const fb = fallbackDirector(metrics, interpolator.current, deltas);
      applyDirectorResponse(fb);
    }
  }).catch(() => {
    setDirectorStatus('');
    const fb = fallbackDirector(analyzer.analyze(), interpolator.current, deltas);
    applyDirectorResponse(fb);
  });
}

/** Automatic performance-to-director call (every 4 bars). */
function autoDirectorCall(barCount) {
  const metrics = analyzer.analyze();
  const input = director.buildPerformanceInput(
    metrics, interpolator.current, barCount, barsSinceParamChange,
  );

  setDirectorStatus('Thinking...');

  director.getDirection(input).then((response) => {
    setDirectorStatus('');
    if (response) {
      applyDirectorResponse(response);
    } else {
      // Opus failed or pending — use fresh metrics for fallback
      const freshMetrics = analyzer.analyze();
      const fb = fallbackDirector(freshMetrics, interpolator.current);
      applyDirectorResponse(fb);
    }
  }).catch(() => {
    setDirectorStatus('');
    const freshMetrics = analyzer.analyze();
    const fb = fallbackDirector(freshMetrics, interpolator.current);
    applyDirectorResponse(fb);
  });
}

// --- Internal clock helpers ---

function startInternalClock() {
  if (clockWorker) return;
  clockWorker = new Worker(new URL('./clock-worker.js', import.meta.url));
  clockWorker.onmessage = onClockTick;
  clockWorker.onerror = () => {
    showToast('Clock worker error — playback stopped', 'error');
    stopPlayback();
  };
  clockWorker.postMessage({ type: 'start', bpm: currentBpm });
}

function stopInternalClock() {
  if (!clockWorker) return;
  clockWorker.postMessage({ type: 'stop' });
  clockWorker.terminate();
  clockWorker = null;
}

// --- Clock port management ---

function selectClockPort(id) {
  // Detach from previous port
  if (clockPort) {
    clockPort.onmidimessage = null;
    clockPort = null;
  }

  if (!midi.access || !id) return;

  clockPort = midi.access.inputs.get(id) || null;
  if (clockPort) {
    clockPort.onmidimessage = (e) => {
      if (syncMode !== 'internal') midiClock.handleMessage(e);
    };
  }
}

// --- External clock callbacks ---

function onExternalStep() {
  // Same tick processing as internal clock
  onClockTick();
}

function onExternalStart() {
  engine.start();
  stopInternalClock();
  externalClockActive = true;
  setSyncIndicator('external');
  playing = true;
  lastBarCount = 0;
  barsSinceParamChange = 0;
  initListenPhase();
  if (!listenPhaseActive) setStatus('Playing (ext)');
}

function onExternalStop() {
  engine.stop();
  midi.allNotesOff();
  externalClockActive = false;
  updatePlayhead(-1);
  playing = false;
  resetListenState();
  if (syncMode === 'auto') {
    setSyncIndicator('waiting');
  }
  setStatus('Stopped (ext)');
}

function onExternalContinue() {
  engine.continue();
  externalClockActive = true;
  setSyncIndicator('external');
  playing = true;
  setStatus('Playing (ext)');
}

function onExternalBpmChange(bpm) {
  currentBpm = bpm;
  engine.setBpm(bpm);
  const bpmInput = document.getElementById('input-bpm');
  bpmInput.value = bpm;
  bpmInput.readOnly = true;
}

function onExternalPositionChange(step, bar) {
  engine.setPosition(step, bar);
}

function onExternalClockDetected() {
  externalClockActive = true;
  stopInternalClock();
  setSyncIndicator('external');

  // If DAW is already playing (clock ticks arrive without a preceding Start message),
  // auto-start the engine so we don't silently ignore ticks
  if (!playing) {
    engine.setBpm(currentBpm);
    engine.start();
    playing = true;
    lastBarCount = 0;
    barsSinceParamChange = 0;
    initListenPhase();
    if (!listenPhaseActive) setStatus('Playing (ext)');
  }

  if (syncMode === 'auto') {
    showToast('External MIDI clock detected', 'info');
  }
}

function onExternalClockLost() {
  externalClockActive = false;
  if (syncMode === 'auto' && playing) {
    // Fallback to internal clock
    startInternalClock();
    setSyncIndicator('fallback');
    showToast('External clock lost — using internal fallback', 'info');
  } else {
    setSyncIndicator(syncMode === 'external' ? 'waiting' : 'off');
  }
}

// --- Main ---

async function main() {
  initUI();
  initToasts();
  setStatus('Initializing...');

  // Init MIDI output
  try {
    const ports = await midi.init();
    populatePorts(ports);
    if (ports.length > 0) {
      midi.selectPort(ports[0].id);
      document.getElementById('midi-port').value = ports[0].id;
    } else {
      showToast('No MIDI output ports found. Connect a MIDI device or virtual port.', 'info', 6000);
    }
  } catch (err) {
    setStatus('MIDI not available: ' + err.message);
    showToast('MIDI init failed: ' + err.message, 'error');
    console.error('MIDI init failed:', err);
  }

  // Init engine (WASM)
  try {
    await engine.init(PRESET_SEEDS[0]);
    setStatus('Ready');
    enableTransport(true);
  } catch (err) {
    setStatus('WASM load failed: ' + err.message);
    showToast('Engine failed to load: ' + err.message, 'error');
    console.error('Engine init failed:', err);
    return;
  }

  // Refresh grid with initial patterns
  refreshAllGrids();

  // Init knobs
  seedKnob = new ArcKnob({
    label: 'Seed', min: 0, max: 127, value: 0,
    onChange(val) {
      engine.setSeed(PRESET_SEEDS[val]);
      engine.regenerate(0x0F);
      if (!playing) refreshAllGrids();
    },
  });
  document.getElementById('knob-seed').appendChild(seedKnob.render());

  swingKnob = new ArcKnob({
    label: 'Swing', min: 0, max: 127, value: 0,
    onChange(val) { engine.setSwing(val); },
  });
  document.getElementById('knob-swing').appendChild(swingKnob.render());

  // Init input pads
  inputPads = new InputPads({ onNoteOn: handleNoteOn, onNoteOff: handleNoteOff });
  inputPads.buildUI(document.getElementById('pad-container'));
  inputPads.attachKeyboard();

  // Init MIDI clock
  midiClock = new MidiClock({
    onStep: onExternalStep,
    onStart: onExternalStart,
    onStop: onExternalStop,
    onContinue: onExternalContinue,
    onBpmChange: onExternalBpmChange,
    onPositionChange: onExternalPositionChange,
    onClockDetected: onExternalClockDetected,
    onClockLost: onExternalClockLost,
  });

  // Init MIDI input for notes (reuses MIDIAccess from output)
  midiInput = new MidiInput({
    onNoteOn: handleNoteOn,
    onNoteOff: handleNoteOff,
    onControlChange: handleControlChange,
  });
  if (midi.access) {
    midiInput.init(midi.access);
    const inputPorts = midiInput.getPorts();
    populateInputPorts(inputPorts);
    populateClockPorts(inputPorts);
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

  // Enable command input
  setCommandEnabled(true);

  // Init voice input
  if (InputVoice.isSupported()) {
    inputVoice = new InputVoice({
      onCommand: (text) => {
        setVoiceTranscript('');
        sendCommand(text);
      },
      onTranscript: (text) => setVoiceTranscript(text),
      onStateChange: (state) => setVoiceState(state),
      onError: (message) => showToast(message, 'error'),
    });
    setVoiceEnabled(true);
  } else {
    document.getElementById('btn-voice').style.display = 'none';
  }

  // Init 3D visualization
  const vizCanvas = document.getElementById('viz-canvas');
  if (vizCanvas) {
    cityViz = new CityViz(vizCanvas);
    eventBridge = new EventBridge(cityViz);
    cityViz.start();
  }

  // --- Wire UI events ---

  document.getElementById('midi-port').addEventListener('change', (e) => {
    midi.selectPort(e.target.value);
  });

  document.getElementById('midi-input-port').addEventListener('change', (e) => {
    midiInput.selectPort(e.target.value);
  });

  document.getElementById('midi-clock-port').addEventListener('change', (e) => {
    selectClockPort(e.target.value);
  });

  document.getElementById('btn-play').addEventListener('click', startPlayback);
  document.getElementById('btn-stop').addEventListener('click', stopPlayback);

  // Sync mode selector
  document.getElementById('sync-mode').addEventListener('change', (e) => {
    const prev = syncMode;
    syncMode = e.target.value;

    if (playing) {
      stopPlayback();
    }

    // Disable previous clock listener
    if (prev !== 'internal') {
      midiClock.disable();
    }

    if (syncMode === 'external' || syncMode === 'auto') {
      // Show clock port selector so user can pick the DAW's MIDI source
      showClockPort(true);
      // Auto-select first clock port if none selected yet
      const clockSelect = document.getElementById('midi-clock-port');
      if (!clockPort && clockSelect.options.length > 1) {
        clockSelect.selectedIndex = 1;
        selectClockPort(clockSelect.value);
      }
      if (syncMode === 'external') {
        midiClock.enable();
        setSyncIndicator('waiting');
        setStatus('Waiting for external clock...');
      } else {
        setSyncIndicator('off');
        setStatus('Ready');
      }
    } else {
      showClockPort(false);
      setSyncIndicator('off');
      setStatus('Ready');
    }
  });

  document.getElementById('input-bpm').addEventListener('change', (e) => {
    currentBpm = parseInt(e.target.value) || 120;
    engine.setBpm(currentBpm);
    if (clockWorker) {
      clockWorker.postMessage({ type: 'setBpm', bpm: currentBpm });
    }
  });

  // Lead-in bars
  document.getElementById('input-leadin').addEventListener('change', (e) => {
    leadInBars = Math.max(0, Math.min(8, parseInt(e.target.value) || 0));
    e.target.value = leadInBars;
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

  // Text command input
  const commandInput = document.getElementById('command-input');
  const sendBtn = document.getElementById('btn-send-command');

  commandInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      sendCommand(commandInput.value);
      commandInput.value = '';
    }
  });

  sendBtn.addEventListener('click', () => {
    sendCommand(commandInput.value);
    commandInput.value = '';
  });

  // Voice button
  document.getElementById('btn-voice').addEventListener('click', () => {
    if (inputVoice) inputVoice.startListening();
  });
}

function startPlayback() {
  if (playing) return;
  lastBarCount = 0;
  barsSinceParamChange = 0;
  engine.setBpm(currentBpm);

  if (syncMode === 'external') {
    // Clock listener is already enabled from dropdown change.
    // Ensure it's enabled in case user clicks Play before changing dropdown.
    midiClock.enable();
    setSyncIndicator('waiting');
    setStatus('Waiting for external clock...');
    // Don't set playing=true yet — onExternalClockDetected/onExternalStart will do that
    return;
  }

  if (syncMode === 'auto') {
    // Start internal clock immediately + enable external clock detection
    midiClock.enable();
    engine.start();
    startInternalClock();
    playing = true;
    setSyncIndicator('internal');
    initListenPhase();
    if (!listenPhaseActive) setStatus('Playing');
    return;
  }

  // Internal mode
  engine.start();
  startInternalClock();
  playing = true;
  setSyncIndicator('internal');
  initListenPhase();
  if (!listenPhaseActive) setStatus('Playing');
}

function stopPlayback() {
  // Allow stop even if not playing (to clean up waiting state)
  playing = false;
  externalClockActive = false;

  stopInternalClock();
  midiClock.disable();

  engine.stop();
  midi.allNotesOff();
  updatePlayhead(-1);
  setSyncIndicator('off');
  resetListenState();
  if (cityViz) cityViz.reset();
  setStatus('Stopped');

  // Restore BPM input editability
  document.getElementById('input-bpm').readOnly = false;
}

function onClockTick() {
  const events = engine.tick();
  const step = engine.getStep();
  const barCount = engine.getBarCount();

  // Convert step duration to ms: one 16th note = 60000 / bpm / 4
  const stepMs = 60000 / currentBpm / 4;

  // Send MIDI for each event, respecting track mute + listen/staged entry
  if (!listenPhaseActive) {
    for (const ev of events) {
      // Map channel to track index for mute check
      const trackIdx = CHANNEL_MAP.indexOf(ev.channel);
      if (trackIdx === 2 && melodyDucked) continue;
      if (trackIdx !== -1 && trackMute[trackIdx]) continue;
      if (trackIdx !== -1 && !isTrackAllowed(trackIdx)) continue;

      midi.sendNoteOn(ev.channel, ev.note, ev.velocity);
      const durationMs = Math.max(ev.duration * stepMs, stepMs * 0.8);
      midi.scheduleNoteOff(ev.channel, ev.note, durationMs);
    }
  }

  // Forward note events to viz
  if (eventBridge) eventBridge.onTick(events, step, barCount);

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
    barsSinceParamChange++;
    barsSinceReactiveCall++;
    refreshAllGrids();

    // --- Listen phase bar counting ---
    if (listenPhaseActive) {
      listenBarsElapsed++;
      if (listenBarsElapsed >= leadInBars && listenPlayerNoteCount > 0) {
        endListenPhase();
      } else if (listenBarsElapsed >= leadInBars) {
        setStatus('Waiting for you to play...');
      } else {
        setStatus('Listening ' + listenBarsElapsed + '/' + leadInBars);
      }
    }

    // --- Staged entry progression ---
    if (!listenPhaseActive && stagedEntryPhase > 0 && stagedEntryPhase < 3) {
      stagedEntryPhase++;
      if (stagedEntryPhase >= 3) {
        showToast('Full band in', 'info');
      }
    }

    // --- Reactive 1-bar analysis: ducking + fast scale ---
    const barMs = 4 * 60000 / currentBpm;
    const reactive = analyzer.analyzeWindow(barMs);

    // Update viz energy from reactive metrics
    if (eventBridge) eventBridge.onBarBoundary(barCount, reactive);

    // Melody ducking
    let shouldDuck = false;
    if (reactive.notes_per_second > 4) {
      shouldDuck = true;
    }
    if (reactive.max_hold_ms > barMs && reactive.notes_per_second < 2) {
      shouldDuck = true;
    }

    if (shouldDuck) {
      if (!melodyDucked) {
        const reason = reactive.notes_per_second > 4
          ? "Melody ducked — you're soloing"
          : "Melody ducked — following your sustain";
        setIntent(reason);
      }
      melodyDucked = true;
      duckGraceBars = 0;
    } else if (melodyDucked) {
      duckGraceBars++;
      if (duckGraceBars >= 2) {
        melodyDucked = false;
        duckGraceBars = 0;
        setIntent('Melody back');
      }
    }

    // Fast scale update (every bar, stricter confidence than 4-bar director)
    if (reactive.key_confidence > 0.5 && reactive.detected_scale) {
      const currentScale = interpolator.current.scale;
      if (reactive.detected_scale !== currentScale ||
          reactive.detected_root !== currentRoot) {
        const mask = getScaleMask(reactive.detected_scale);
        if (mask !== undefined) {
          currentRoot = reactive.detected_root;
          engine.setScale(currentRoot, mask);
          const rootName = NOTE_NAMES[currentRoot];
          showToast(`Following your key — ${rootName} ${reactive.detected_scale}`, 'info');
        }
      }
    }

    // --- Reactive energy/progression detection ---
    const deltas = detectSignificantChange(previousBarAnalysis, reactive);
    previousBarAnalysis = reactive;

    if (deltas && barsSinceReactiveCall >= REACTIVE_COOLDOWN_BARS) {
      barsSinceReactiveCall = 0;
      reactiveDirectorCall(barCount, deltas);
    } else if (barCount % 4 === 0) {
      // Regular 4-bar director call
      autoDirectorCall(barCount);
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

  // Drums: individual layer params + global density
  const drumPtr = engine.drumParams();
  if (drumPtr) {
    if (params.drum_density !== undefined) m.HEAPU8[drumPtr + 25] = Math.round(params.drum_density);
    // Layer 0 (kick, note=36): ptr+1=hits, ptr+3=rotation
    if (params.drum_kick_hits !== undefined) m.HEAPU8[drumPtr + 1] = Math.round(params.drum_kick_hits);
    if (params.drum_kick_rotation !== undefined) m.HEAPU8[drumPtr + 3] = Math.round(params.drum_kick_rotation);
    // Layer 1 (snare, note=38): ptr+7=hits, ptr+9=rotation
    if (params.drum_snare_hits !== undefined) m.HEAPU8[drumPtr + 7] = Math.round(params.drum_snare_hits);
    if (params.drum_snare_rotation !== undefined) m.HEAPU8[drumPtr + 9] = Math.round(params.drum_snare_rotation);
    // Layer 2 (hat, note=42): ptr+13=hits, ptr+15=rotation
    if (params.drum_hat_hits !== undefined) m.HEAPU8[drumPtr + 13] = Math.round(params.drum_hat_hits);
    if (params.drum_hat_rotation !== undefined) m.HEAPU8[drumPtr + 15] = Math.round(params.drum_hat_rotation);
  }

  // Harmony: ptr+0=interval, +1=mode, +2=thin_rhythm
  const harmPtr = engine.harmonyParams();
  if (harmPtr) {
    if (params.harmony_interval !== undefined) m.HEAPU8[harmPtr] = Math.round(params.harmony_interval);
    if (params.harmony_mode !== undefined) m.HEAPU8[harmPtr + 1] = params.harmony_mode === 'below' ? 1 : 0;
    if (params.harmony_thin !== undefined) m.HEAPU8[harmPtr + 2] = params.harmony_thin ? 1 : 0;
  }

  // Swing
  if (params.swing !== undefined) {
    engine.setSwing(Math.round(params.swing));
    if (swingKnob) swingKnob.setValue(Math.round(params.swing));
  }

  // Root
  if (params.root !== undefined && typeof params.root === 'number') {
    currentRoot = params.root;
  }

  // Scale (and/or root change)
  if (params.scale !== undefined) {
    const mask = getScaleMask(params.scale);
    if (mask !== undefined) {
      engine.setScale(currentRoot, mask);
    }
  } else if (params.root !== undefined) {
    // Root changed but scale name didn't — re-apply current scale at new root
    const currentScale = interpolator.current.scale;
    if (currentScale) {
      const mask = getScaleMask(currentScale);
      if (mask !== undefined) {
        engine.setScale(currentRoot, mask);
      }
    }
  }

  // Track mute (stored as module-level state, applied in onClockTick)
  if (params.track_mute !== undefined && Array.isArray(params.track_mute)) {
    trackMute = params.track_mute;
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
