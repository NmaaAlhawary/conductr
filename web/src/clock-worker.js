/**
 * Clock Worker — Web Worker that fires tick messages at 16th-note intervals.
 * Runs setInterval off the main thread for more reliable MIDI timing.
 */

let timerId = null;

self.onmessage = (e) => {
  const { type, bpm } = e.data;

  switch (type) {
    case 'start': {
      if (timerId !== null) clearInterval(timerId);
      const intervalMs = 60000 / bpm / 4; // 16th notes
      timerId = setInterval(() => {
        self.postMessage({ type: 'tick' });
      }, intervalMs);
      break;
    }

    case 'stop': {
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      break;
    }

    case 'setBpm': {
      if (timerId !== null) {
        clearInterval(timerId);
        const intervalMs = 60000 / bpm / 4;
        timerId = setInterval(() => {
          self.postMessage({ type: 'tick' });
        }, intervalMs);
      }
      break;
    }
  }
};
