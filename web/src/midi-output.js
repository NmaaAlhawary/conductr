/**
 * MidiOutput — Web MIDI API output wrapper.
 * Handles port selection, note-on/off sending, and scheduled note-offs.
 */

export class MidiOutput {
  constructor() {
    this._access = null;
    this._port = null;
    this._pendingOffs = []; // { timeoutId, channel, note }
  }

  /** Request MIDI access and return array of { id, name } for output ports. */
  async init() {
    this._access = await navigator.requestMIDIAccess();
    return this.getPorts();
  }

  getPorts() {
    const ports = [];
    for (const [id, port] of this._access.outputs) {
      ports.push({ id, name: port.name });
    }
    return ports;
  }

  /** Expose MIDIAccess for reuse by MidiInput. */
  get access() {
    return this._access;
  }

  selectPort(id) {
    this._port = this._access.outputs.get(id) || null;
  }

  sendNoteOn(channel, note, velocity) {
    if (!this._port) return;
    const status = 0x90 | (channel & 0x0F);
    this._port.send([status, note & 0x7F, velocity & 0x7F]);
  }

  sendNoteOff(channel, note) {
    if (!this._port) return;
    const status = 0x80 | (channel & 0x0F);
    this._port.send([status, note & 0x7F, 0]);
  }

  /** Schedule a note-off after durationMs. */
  scheduleNoteOff(channel, note, durationMs) {
    const timeoutId = setTimeout(() => {
      this.sendNoteOff(channel, note);
      this._pendingOffs = this._pendingOffs.filter((p) => p.timeoutId !== timeoutId);
    }, durationMs);
    this._pendingOffs.push({ timeoutId, channel, note });
  }

  /** Cancel all pending note-offs, send note-off for each, and CC 123 on active channels. */
  allNotesOff() {
    for (const pending of this._pendingOffs) {
      clearTimeout(pending.timeoutId);
      this.sendNoteOff(pending.channel, pending.note);
    }
    this._pendingOffs = [];

    if (!this._port) return;

    // CC 123 (All Notes Off) on channels: 0 (bass/ch1), 1 (melody/ch2), 2 (harmony/ch3), 4 (user echo/ch5), 9 (drums/ch10)
    for (const ch of [0, 1, 2, 4, 9]) {
      this._port.send([0xB0 | ch, 123, 0]);
    }
  }
}
