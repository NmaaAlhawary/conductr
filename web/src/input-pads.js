/**
 * InputPads — Virtual chromatic pads with keyboard and pointer input.
 * Two rows: C3-B3 (lower) and C4-B4 (upper).
 */

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_INDICES = [1, 3, 6, 8, 10]; // semitone indices that are "black keys"

// Keyboard mapping: key → MIDI note
const KEY_MAP = {
  // Lower row: Z-M = C3(60) through F#3(66)
  z: 60, x: 61, c: 62, v: 63, b: 64, n: 65, m: 66,
  // Upper row: Q-P = C4(72) through A4(81)
  q: 72, w: 73, e: 74, r: 75, t: 76, y: 77, u: 78, i: 79, o: 80, p: 81,
};

// Reverse map: note → key label for display
const NOTE_KEY_LABELS = {};
for (const [key, note] of Object.entries(KEY_MAP)) {
  NOTE_KEY_LABELS[note] = key.toUpperCase();
}

const DEFAULT_VELOCITY = 100;

export class InputPads {
  constructor({ onNoteOn, onNoteOff }) {
    this._onNoteOn = onNoteOn;
    this._onNoteOff = onNoteOff;
    this._enabled = true;
    this._activeKeys = new Set();  // currently held keyboard keys
    this._padElements = {};        // note → DOM element
    this._keydownHandler = null;
    this._keyupHandler = null;
  }

  buildUI(container) {
    // Row 1: C4(72) - B4(83) — upper octave
    const upperRow = this._buildRow(72, 12);
    // Row 2: C3(60) - B3(71) — lower octave
    const lowerRow = this._buildRow(60, 12);

    container.appendChild(upperRow);
    container.appendChild(lowerRow);
  }

  _buildRow(startNote, count) {
    const row = document.createElement('div');
    row.className = 'pad-row';

    for (let i = 0; i < count; i++) {
      const note = startNote + i;
      const semitone = note % 12;
      const octave = Math.floor(note / 12) - 1;
      const isBlack = BLACK_INDICES.includes(semitone);

      const pad = document.createElement('div');
      pad.className = 'pad' + (isBlack ? ' pad-black' : '');
      pad.dataset.note = note;

      const nameSpan = document.createElement('span');
      nameSpan.textContent = NOTE_NAMES[semitone] + octave;
      pad.appendChild(nameSpan);

      // Keyboard shortcut label
      const keyLabel = NOTE_KEY_LABELS[note];
      if (keyLabel) {
        const keySpan = document.createElement('span');
        keySpan.className = 'pad-key';
        keySpan.textContent = keyLabel;
        pad.appendChild(keySpan);
      }

      // Pointer events
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!this._enabled) return;
        this._noteOn(note, pad);
      });
      pad.addEventListener('pointerup', (e) => {
        e.preventDefault();
        this._noteOff(note, pad);
      });
      pad.addEventListener('pointerleave', (e) => {
        if (pad.classList.contains('pad-active')) {
          this._noteOff(note, pad);
        }
      });

      this._padElements[note] = pad;
      row.appendChild(pad);
    }

    return row;
  }

  attachKeyboard() {
    this._keydownHandler = (e) => {
      if (!this._enabled) return;
      // Skip if focused on text input
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      // Ignore key repeats
      if (e.repeat) return;

      const note = KEY_MAP[e.key.toLowerCase()];
      if (note === undefined) return;
      if (this._activeKeys.has(e.key.toLowerCase())) return;

      this._activeKeys.add(e.key.toLowerCase());
      const pad = this._padElements[note];
      this._noteOn(note, pad);
    };

    this._keyupHandler = (e) => {
      const key = e.key.toLowerCase();
      if (!this._activeKeys.has(key)) return;

      this._activeKeys.delete(key);
      const note = KEY_MAP[key];
      if (note === undefined) return;
      const pad = this._padElements[note];
      this._noteOff(note, pad);
    };

    window.addEventListener('keydown', this._keydownHandler);
    window.addEventListener('keyup', this._keyupHandler);
  }

  _noteOn(note, pad) {
    if (pad) pad.classList.add('pad-active');
    this._onNoteOn(note, DEFAULT_VELOCITY);
  }

  _noteOff(note, pad) {
    if (pad) pad.classList.remove('pad-active');
    this._onNoteOff(note);
  }

  enable() {
    this._enabled = true;
  }

  disable() {
    this._enabled = false;
    // Release any held keys
    for (const key of this._activeKeys) {
      const note = KEY_MAP[key];
      if (note !== undefined) {
        const pad = this._padElements[note];
        this._noteOff(note, pad);
      }
    }
    this._activeKeys.clear();
  }
}
