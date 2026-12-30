/**
 * BuiltinSynth — sample player that behaves like a Web MIDI output port.
 * It implements send([status, data1, data2]), so MidiOutput can use it like any
 * other port and the app is audible without a DAW or virtual MIDI device.
 *
 * Plays recordings from /public/samples (sources: public/samples/CREDITS.md).
 */

export const BUILTIN_SYNTH_ID = 'builtin-synth';

const SAMPLE_URL = `${import.meta.env.BASE_URL}samples`;

// Channel (0-based) → instrument. Samples exist every 3 semitones from `low` to
// `high`; notes in between are pitch-shifted by at most one semitone.
const INSTRUMENTS = {
  0: { dir: 'bass', low: 24, high: 54, gain: 2.6, pan: 0, reverb: 0.04, release: 0.09 },
  1: { dir: 'guitar', low: 45, high: 96, gain: 2.2, pan: -0.25, reverb: 0.22, release: 0.5 },
  2: { dir: 'strings', low: 45, high: 96, gain: 2.0, pan: 0.3, reverb: 0.4, release: 0.6 },
  4: { dir: 'piano', low: 57, high: 87, gain: 1.1, pan: 0.05, reverb: 0.25, release: 0.4 },
};

const DRUM_CHANNEL = 9;
const DRUM_LAYERS = 4; // recorded soft → hard
const DRUMS = {
  kick: { takes: 2, gain: 0.85, pan: 0, reverb: 0.05 },
  snare: { takes: 2, gain: 1.1, pan: -0.08, reverb: 0.2 },
  hat: { takes: 3, gain: 0.9, pan: 0.3, reverb: 0.1 },
};

function drumForNote(note) {
  if (note <= 36) return 'kick';
  if (note <= 40) return 'snare';
  return 'hat';
}

/** Seconds of encoder padding/silence before the sound starts. */
function findOnset(buffer) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (const x of data) peak = Math.max(peak, Math.abs(x));
  const i = data.findIndex((x) => Math.abs(x) > peak * 0.02);
  return Math.max(0, i / buffer.sampleRate - 0.002);
}

export class BuiltinSynth {
  constructor() {
    this._ctx = null;
    this._buses = new Map();   // instrument/drum settings → input node
    this._samples = new Map(); // "dir/name" → { buffer, onset }
    this._active = new Map();  // "channel:note" → { src, amp, release }
    this._lastTake = {};
    this.ready = this._load();
  }

  async _load() {
    const names = [];
    for (const { dir, low, high } of Object.values(INSTRUMENTS)) {
      for (let n = low; n <= high; n += 3) names.push(`${dir}/${n}`);
    }
    for (const [drum, { takes }] of Object.entries(DRUMS)) {
      for (let l = 1; l <= DRUM_LAYERS; l++) {
        for (let t = 1; t <= takes; t++) names.push(`drums/${drum}_${l}_${t}`);
      }
    }
    // An offline context can decode before the user has interacted with the page.
    const decoder = new OfflineAudioContext(2, 1, 44100);
    const results = await Promise.allSettled(names.map(async (name) => {
      const res = await fetch(`${SAMPLE_URL}/${name}.mp3`);
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      const buffer = await decoder.decodeAudioData(await res.arrayBuffer());
      this._samples.set(name, { buffer, onset: findOnset(buffer) });
    }));
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length) {
      console.error(`[BuiltinSynth] ${failed.length} samples failed to load:`, failed[0].reason);
    }
  }

  /** Create/resume audio. Browsers require this to follow a user gesture. */
  resume() {
    if (!this._ctx) this._buildGraph();
    if (this._ctx.state === 'suspended') this._ctx.resume();
  }

  _buildGraph() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this._ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(compressor).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = this._roomImpulse(1.6);
    reverb.connect(master);

    for (const settings of [...Object.values(INSTRUMENTS), ...Object.values(DRUMS)]) {
      const input = ctx.createGain();
      input.gain.value = settings.gain;
      const pan = ctx.createStereoPanner();
      pan.pan.value = settings.pan;
      const send = ctx.createGain();
      send.gain.value = settings.reverb;
      input.connect(pan);
      pan.connect(master);
      pan.connect(send).connect(reverb);
      this._buses.set(settings, input);
    }
  }

  /** Decaying stereo noise that darkens over time, like a medium-sized room. */
  _roomImpulse(seconds) {
    const { sampleRate } = this._ctx;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this._ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const pos = i / length;
        smooth += (Math.random() * 2 - 1 - smooth) * (0.6 - 0.5 * pos);
        data[i] = smooth * Math.exp(-6 * pos);
      }
    }
    return buffer;
  }

  /** Same signature as MIDIOutput.send (timestamps are not supported). */
  send([status, data1, data2]) {
    const type = status & 0xF0;
    const channel = status & 0x0F;
    if (type === 0x90 && data2 > 0) {
      this.resume();
      if (channel === DRUM_CHANNEL) this._drum(data1, data2 / 127);
      else this._noteOn(channel, data1, data2 / 127);
    } else if (type === 0x80 || type === 0x90) {
      this._noteOff(`${channel}:${data1}`);
    } else if (type === 0xB0 && data1 === 123) {
      for (const key of [...this._active.keys()]) {
        if (key.startsWith(`${channel}:`)) this._noteOff(key);
      }
    }
  }

  /** Start a sample; returns its nodes, or null if it is not loaded. */
  _play(name, settings, { rate = 1, level, cutoff }) {
    const sample = this._samples.get(name);
    if (!sample) return null;
    const ctx = this._ctx;
    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    src.playbackRate.value = rate;
    const amp = ctx.createGain();
    amp.gain.value = level;
    let node = src;
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      node = src.connect(filter);
    }
    node.connect(amp).connect(this._buses.get(settings));
    src.start(0, sample.onset);
    return { src, amp };
  }

  _noteOn(channel, note, vel) {
    const key = `${channel}:${note}`;
    this._noteOff(key);
    const inst = INSTRUMENTS[channel] || INSTRUMENTS[1];
    const nearest = inst.low + Math.round((note - inst.low) / 3) * 3;
    const root = Math.min(inst.high, Math.max(inst.low, nearest));
    const voice = this._play(`${inst.dir}/${root}`, inst, {
      rate: 2 ** ((note - root) / 12),
      level: vel ** 1.4,
      cutoff: 1200 + 12000 * vel ** 1.5, // softer notes are darker
    });
    if (voice) this._active.set(key, { ...voice, release: inst.release });
  }

  _noteOff(key) {
    const voice = this._active.get(key);
    if (!voice) return;
    this._active.delete(key);
    const t = this._ctx.currentTime;
    voice.amp.gain.setTargetAtTime(0, t, voice.release / 4);
    voice.src.stop(t + voice.release * 2);
  }

  _drum(note, vel) {
    const drum = drumForNote(note);
    const settings = DRUMS[drum];
    const layer = Math.min(DRUM_LAYERS, Math.floor(vel * DRUM_LAYERS) + 1);
    // Rotate takes so repeated hits don't sound identical.
    const take = ((this._lastTake[drum] || 0) % settings.takes) + 1;
    this._lastTake[drum] = take;
    this._play(`drums/${drum}_${layer}_${take}`, settings, { level: vel ** 1.4 });
  }
}
