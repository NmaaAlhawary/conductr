/**
 * PerformanceAnalyzer — 8-second sliding window that extracts musical metrics
 * from player input. Fed to Opus director in Phase 4.
 */

import { detectKey, NOTE_NAMES } from './scale-map.js';

export class PerformanceAnalyzer {
  constructor(windowDuration = 8000) {
    this._windowMs = windowDuration;
    this._history = []; // { note, velocity, timestamp }
    this._heldNotes = new Map(); // note → { velocity, timestamp }
  }

  recordNote(note, velocity, timestamp) {
    this._history.push({ note, velocity, timestamp });
    this._heldNotes.set(note, { velocity, timestamp });
    this._trim(timestamp);
  }

  recordNoteOff(note) {
    this._heldNotes.delete(note);
  }

  analyze() {
    const now = performance.now();
    this._trim(now);

    const h = this._history;
    if (h.length === 0) {
      return {
        notes_per_second: 0,
        avg_velocity: 0,
        velocity_trend: 0,
        pitch_range_semitones: 0,
        lowest_note: 0,
        highest_note: 0,
        silence_ratio: 1,
        detected_root: null,
        detected_root_name: null,
        detected_scale: null,
        key_confidence: 0,
      };
    }

    const windowSec = this._windowMs / 1000;
    const notes_per_second = h.length / windowSec;

    // Average velocity
    let velSum = 0;
    for (let i = 0; i < h.length; i++) velSum += h[i].velocity;
    const avg_velocity = velSum / h.length;

    // Velocity trend: difference between avg of second half vs first half
    let velocity_trend = 0;
    if (h.length >= 2) {
      const mid = Math.floor(h.length / 2);
      let firstSum = 0, secondSum = 0;
      for (let i = 0; i < mid; i++) firstSum += h[i].velocity;
      for (let i = mid; i < h.length; i++) secondSum += h[i].velocity;
      const firstAvg = firstSum / mid;
      const secondAvg = secondSum / (h.length - mid);
      velocity_trend = secondAvg - firstAvg;
    }

    // Pitch range
    let lowest = 127, highest = 0;
    for (let i = 0; i < h.length; i++) {
      if (h[i].note < lowest) lowest = h[i].note;
      if (h[i].note > highest) highest = h[i].note;
    }

    // Silence ratio: fraction of window with no notes
    // Approximate by looking at time gaps between notes
    let coveredMs = 0;
    for (let i = 1; i < h.length; i++) {
      const gap = h[i].timestamp - h[i - 1].timestamp;
      if (gap < 500) coveredMs += gap; // notes within 500ms count as "active"
    }
    // First note also covers some time
    if (h.length > 0) coveredMs += 100;
    const silence_ratio = Math.max(0, 1 - coveredMs / this._windowMs);

    // Pitch class histogram for key detection
    const pcHistogram = new Array(12).fill(0);
    for (let i = 0; i < h.length; i++) {
      pcHistogram[h[i].note % 12]++;
    }
    const key = detectKey(pcHistogram);

    return {
      notes_per_second: Math.round(notes_per_second * 100) / 100,
      avg_velocity: Math.round(avg_velocity),
      velocity_trend: Math.round(velocity_trend),
      pitch_range_semitones: highest - lowest,
      lowest_note: lowest,
      highest_note: highest,
      silence_ratio: Math.round(silence_ratio * 100) / 100,
      detected_root: key ? key.root : null,
      detected_root_name: key ? NOTE_NAMES[key.root] : null,
      detected_scale: key ? key.scale : null,
      key_confidence: key ? Math.round(key.confidence * 100) / 100 : 0,
    };
  }

  /** Analyze only the last windowMs of history — for reactive 1-bar checks. */
  analyzeWindow(windowMs) {
    const now = performance.now();
    this._trim(now);

    const cutoff = now - windowMs;
    const h = this._history.filter(e => e.timestamp >= cutoff);

    if (h.length === 0) {
      return {
        notes_per_second: 0,
        avg_velocity: 0,
        velocity_trend: 0,
        pitch_range_semitones: 0,
        lowest_note: 0,
        highest_note: 0,
        silence_ratio: 1,
        detected_root: null,
        detected_root_name: null,
        detected_scale: null,
        key_confidence: 0,
        held_note_count: this._heldNotes.size,
        max_hold_ms: this._maxHoldMs(now),
      };
    }

    const windowSec = windowMs / 1000;
    const notes_per_second = h.length / windowSec;

    let velSum = 0;
    for (let i = 0; i < h.length; i++) velSum += h[i].velocity;
    const avg_velocity = velSum / h.length;

    let velocity_trend = 0;
    if (h.length >= 2) {
      const mid = Math.floor(h.length / 2);
      let firstSum = 0, secondSum = 0;
      for (let i = 0; i < mid; i++) firstSum += h[i].velocity;
      for (let i = mid; i < h.length; i++) secondSum += h[i].velocity;
      velocity_trend = secondSum / (h.length - mid) - firstSum / mid;
    }

    let lowest = 127, highest = 0;
    for (let i = 0; i < h.length; i++) {
      if (h[i].note < lowest) lowest = h[i].note;
      if (h[i].note > highest) highest = h[i].note;
    }

    let coveredMs = 0;
    for (let i = 1; i < h.length; i++) {
      const gap = h[i].timestamp - h[i - 1].timestamp;
      if (gap < 500) coveredMs += gap;
    }
    if (h.length > 0) coveredMs += 100;
    const silence_ratio = Math.max(0, 1 - coveredMs / windowMs);

    const pcHistogram = new Array(12).fill(0);
    for (let i = 0; i < h.length; i++) {
      pcHistogram[h[i].note % 12]++;
    }
    const key = detectKey(pcHistogram);

    return {
      notes_per_second: Math.round(notes_per_second * 100) / 100,
      avg_velocity: Math.round(avg_velocity),
      velocity_trend: Math.round(velocity_trend),
      pitch_range_semitones: highest - lowest,
      lowest_note: lowest,
      highest_note: highest,
      silence_ratio: Math.round(silence_ratio * 100) / 100,
      detected_root: key ? key.root : null,
      detected_root_name: key ? NOTE_NAMES[key.root] : null,
      detected_scale: key ? key.scale : null,
      key_confidence: key ? Math.round(key.confidence * 100) / 100 : 0,
      held_note_count: this._heldNotes.size,
      max_hold_ms: this._maxHoldMs(now),
    };
  }

  reset() {
    this._history = [];
    this._heldNotes.clear();
  }

  _maxHoldMs(now) {
    let max = 0;
    for (const { timestamp } of this._heldNotes.values()) {
      const hold = now - timestamp;
      if (hold > max) max = hold;
    }
    return Math.round(max);
  }

  _trim(now) {
    const cutoff = now - this._windowMs;
    while (this._history.length > 0 && this._history[0].timestamp < cutoff) {
      this._history.shift();
    }
  }
}
