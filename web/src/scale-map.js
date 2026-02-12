/**
 * Scale mapping — name strings to 12-bit bitmasks for the C engine.
 * Bit 0 = C, bit 1 = C#, etc. A set bit means the note is in the scale.
 */

export const SCALE_MAP = {
  major:       0xAB5,
  minor:       0x5AD,
  dorian:      0x5B5,
  mixolydian:  0x56B,
  pentatonic:  0x295,
  blues:       0x69D,
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Look up a scale bitmask by name. Returns undefined if not found. */
export function getScaleMask(name) {
  return SCALE_MAP[name];
}

/**
 * Detect the best-fitting root + scale from a pitch class histogram.
 * @param {number[]} histogram — 12-element array, histogram[pc] = count of that pitch class
 * @returns {{ root: number, scale: string, confidence: number } | null}
 */
export function detectKey(histogram) {
  const total = histogram.reduce((a, b) => a + b, 0);
  if (total < 3) return null; // need at least a few notes

  let bestRoot = 0;
  let bestScale = 'major';
  let bestScore = -1;

  const scaleNames = Object.keys(SCALE_MAP);

  for (let root = 0; root < 12; root++) {
    for (const name of scaleNames) {
      const mask = SCALE_MAP[name];
      let inScale = 0;
      let outScale = 0;

      for (let pc = 0; pc < 12; pc++) {
        // Rotate: check if pitch class (pc) is in scale rooted at (root)
        const degree = (pc - root + 12) % 12;
        if (mask & (1 << degree)) {
          inScale += histogram[pc];
        } else {
          outScale += histogram[pc];
        }
      }

      // Score: fraction of notes that fit, weighted toward less out-of-scale notes
      const score = (inScale - outScale * 2) / total;
      if (score > bestScore) {
        bestScore = score;
        bestRoot = root;
        bestScale = name;
      }
    }
  }

  // Confidence: how much better is the best fit vs random (7/12 ≈ 0.58 for a 7-note scale)
  const confidence = Math.max(0, Math.min(1, (bestScore + 1) / 2));

  return { root: bestRoot, scale: bestScale, confidence };
}
