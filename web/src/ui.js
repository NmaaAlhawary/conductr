/**
 * UI — Minimal DOM management for pattern grid, transport, and status.
 */

const TRACK_NAMES = ['Drums', 'Bass', 'Melody', 'Harmony'];
const TRACK_CHANNELS = ['Ch 10', 'Ch 1', 'Ch 2', 'Ch 3'];
const STEPS = 16;

let gridCells = null; // [track][step] → DOM element

export function initUI() {
  const container = document.getElementById('grid-container');
  gridCells = [];

  for (let t = 0; t < 4; t++) {
    const row = document.createElement('div');
    row.className = 'grid-row';

    const label = document.createElement('span');
    label.className = 'track-label';
    label.innerHTML = TRACK_NAMES[t] + '<span class="track-channel">' + TRACK_CHANNELS[t] + '</span>';
    row.appendChild(label);

    const cells = [];
    for (let s = 0; s < STEPS; s++) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.dataset.track = t;
      cell.dataset.step = s;
      row.appendChild(cell);
      cells.push(cell);
    }

    gridCells.push(cells);
    container.appendChild(row);
  }
}

export function updateGrid(track, pattern) {
  if (!gridCells) return;
  const cells = gridCells[track];
  for (let s = 0; s < STEPS; s++) {
    const cell = cells[s];
    const ev = pattern[s];
    if (ev && ev.velocity > 0) {
      cell.classList.add('active');
      cell.style.opacity = 0.3 + (ev.velocity / 127) * 0.7;
    } else {
      cell.classList.remove('active');
      cell.style.opacity = '';
    }
  }
}

export function updatePlayhead(step) {
  if (!gridCells) return;
  for (let t = 0; t < 4; t++) {
    for (let s = 0; s < STEPS; s++) {
      gridCells[t][s].classList.toggle('playhead', s === step);
    }
  }
}

export function setStatus(text) {
  document.getElementById('status').textContent = text;
}

export function populatePorts(ports) {
  const select = document.getElementById('midi-port');
  // Clear existing options beyond the placeholder
  while (select.options.length > 1) select.remove(1);
  for (const port of ports) {
    const opt = document.createElement('option');
    opt.value = port.id;
    opt.textContent = port.name;
    select.appendChild(opt);
  }
}

export function enableTransport(enabled) {
  document.getElementById('btn-play').disabled = !enabled;
  document.getElementById('btn-stop').disabled = !enabled;
}

export function populateInputPorts(ports) {
  const select = document.getElementById('midi-input-port');
  while (select.options.length > 1) select.remove(1);
  for (const port of ports) {
    const opt = document.createElement('option');
    opt.value = port.id;
    opt.textContent = port.name;
    select.appendChild(opt);
  }
}

export function setIntent(text) {
  document.getElementById('intent-text').textContent = text;
}

export function setSuggestion(text) {
  document.getElementById('suggestion-text').textContent = text;
}

export function setLockState(locked) {
  const btn = document.getElementById('btn-lock');
  btn.classList.toggle('locked', locked);
  btn.textContent = locked ? 'Locked' : 'Lock';
}

export function setInputMode(mode) {
  const btnPads = document.getElementById('btn-mode-pads');
  const btnMidi = document.getElementById('btn-mode-midi');
  btnPads.classList.toggle('mode-active', mode === 'pads');
  btnMidi.classList.toggle('mode-active', mode === 'midi');
}

export function setCommandEnabled(enabled) {
  const input = document.getElementById('command-input');
  const btn = document.getElementById('btn-send-command');
  input.disabled = !enabled;
  if (btn) btn.disabled = !enabled;
  if (enabled) {
    input.placeholder = 'Tell the band what to play...';
  }
}

export function setDirectorStatus(status) {
  const el = document.getElementById('director-status');
  if (!el) return;
  el.textContent = status;
  el.classList.toggle('thinking', status === 'Thinking...');
}

// --- Toast system ---

let toastContainer = null;

export function initToasts() {
  toastContainer = document.createElement('div');
  toastContainer.id = 'toast-container';
  document.body.appendChild(toastContainer);
}

export function showToast(message, type = 'info', duration = 4000) {
  if (!toastContainer) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('toast-exit');
    toast.addEventListener('animationend', () => toast.remove());
  }, duration);
}

export function populateClockPorts(ports) {
  const select = document.getElementById('midi-clock-port');
  while (select.options.length > 1) select.remove(1);
  for (const port of ports) {
    const opt = document.createElement('option');
    opt.value = port.id;
    opt.textContent = port.name;
    select.appendChild(opt);
  }
}

export function showClockPort(visible) {
  const el = document.getElementById('midi-clock-port');
  if (el) el.style.display = visible ? '' : 'none';
}

// --- Sync indicator ---

/** Set sync indicator state: 'off' | 'internal' | 'external' | 'waiting' | 'fallback' */
export function setSyncIndicator(state) {
  const el = document.getElementById('sync-indicator');
  if (!el) return;
  el.className = '';
  if (state && state !== 'off') {
    el.classList.add('sync-' + state);
  }
}

// --- Voice UI helpers ---

export function setVoiceState(state) {
  const btn = document.getElementById('btn-voice');
  if (!btn) return;
  btn.classList.toggle('listening', state === 'listening');
}

export function setVoiceTranscript(text) {
  const el = document.getElementById('voice-transcript');
  if (!el) return;
  el.textContent = text;
}

export function setVoiceEnabled(enabled) {
  const btn = document.getElementById('btn-voice');
  if (!btn) return;
  btn.disabled = !enabled;
}
