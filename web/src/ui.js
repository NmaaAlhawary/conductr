/**
 * UI — Minimal DOM management for pattern grid, transport, and status.
 */

const TRACK_NAMES = ['Drums', 'Bass', 'Melody', 'Harmony'];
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
    label.textContent = TRACK_NAMES[t];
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
