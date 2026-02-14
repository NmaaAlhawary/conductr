/**
 * MidiInput — Web MIDI API input handler.
 * Routes notes from a physical MIDI controller to engine + analyzer via callbacks.
 */

export class MidiInput {
  constructor({ onNoteOn, onNoteOff, onRawMessage, onControlChange }) {
    this._onNoteOn = onNoteOn;
    this._onNoteOff = onNoteOff;
    this._onRawMessage = onRawMessage || null;
    this._onControlChange = onControlChange || null;
    this._access = null;
    this._port = null;
    this._enabled = true;
    this._messageHandler = this._onMidiMessage.bind(this);
  }

  /** Reuse existing MIDIAccess from MidiOutput to avoid double permission request. */
  init(existingAccess) {
    this._access = existingAccess;
  }

  /** List available MIDI input ports. */
  getPorts() {
    if (!this._access) return [];
    const ports = [];
    for (const [id, port] of this._access.inputs) {
      ports.push({ id, name: port.name });
    }
    return ports;
  }

  /** Select a MIDI input port by ID. Detaches from previous port. */
  selectPort(id) {
    // Detach old listener
    if (this._port) {
      this._port.onmidimessage = null;
    }

    if (!this._access || !id) {
      this._port = null;
      return;
    }

    this._port = this._access.inputs.get(id) || null;
    if (this._port) {
      this._port.onmidimessage = this._messageHandler;
    }
  }

  _onMidiMessage(e) {
    // Forward raw message first (for clock module) — always, even when disabled
    if (this._onRawMessage) this._onRawMessage(e);

    if (!this._enabled) return;
    const [status, data1, data2] = e.data;
    const msgType = status & 0xF0;

    if (msgType === 0x90 && data2 > 0) {
      // Note On
      this._onNoteOn(data1, data2);
    } else if (msgType === 0x80 || (msgType === 0x90 && data2 === 0)) {
      // Note Off
      this._onNoteOff(data1);
    } else if (msgType === 0xB0 && this._onControlChange) {
      // Control Change
      this._onControlChange(data1, data2);
    }
  }

  enable() {
    this._enabled = true;
  }

  disable() {
    this._enabled = false;
  }
}
