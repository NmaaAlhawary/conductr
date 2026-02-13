# web/ — Browser Application

Vite-based browser app that runs the libgenseq WASM engine and outputs MIDI via Web MIDI API.

## Dev Setup

```bash
npm install
npm run dev          # http://localhost:5173
```

Web MIDI requires HTTPS or localhost.

**WASM dependency:** Build `engine/` to WASM first — output files (`web/public/wasm/genseq.js` + `.wasm`) are not checked in. See `engine/CLAUDE.md` for the build command.

## Source Files

| File | Purpose |
|---|---|
| `src/app.js` | Entry point. Wires all modules together, starts tick loop |
| `src/engine-bridge.js` | JS ↔ WASM bridge. Loads module, allocates struct, reads output buffer via HEAPU8 |
| `src/midi-output.js` | Web MIDI API output. Port picker, sendNoteOn/Off/CC helpers |
| `src/midi-input.js` | Web MIDI API input. Routes physical controller to engine + analyzer |
| `src/performance-analyzer.js` | 8-second sliding window. Extracts density, velocity trend, pitch range, silence ratio |
| `src/musical-director.js` | Opus 4.6 integration. Async API calls, conversation history (last 10 exchanges) |
| `src/param-interpolator.js` | Smooth parameter transitions over N bars (linear interpolation + snap-to-target) |
| `src/fallback-director.js` | Rule-based director for when Opus API is unavailable. Energy/silence/range mapping |
| `src/input-pads.js` | Virtual pads + keyboard input. Z-M = lower octave, Q-P = upper octave |
| `src/input-voice.js` | Web Speech API for voice commands, text input box |
| `src/midi-clock.js` | MIDI clock slave. Counts 0xF8 ticks (6 per step), BPM estimation, Start/Stop/Continue, Song Position Pointer, auto-detect with timeout |
| `src/clock-worker.js` | Web Worker tick clock. NOT setInterval on main thread — critical for MIDI timing |
| `src/ui.js` | DOM updates: pattern grid (4x16), playhead, Opus intent/suggestion display, controls |
| `css/style.css` | All styles |
| `index.html` | Single page shell |
| `package.json` | Dependencies and scripts |
| `vite.config.js` | Vite configuration |

## Timing Architecture

The tick clock runs in a **Web Worker** (`clock-worker.js`), not `setInterval` on the main thread. The worker posts `tick` messages; the main thread calls `engine.tick()` and sends MIDI. This is essential for reliable MIDI timing.

## MIDI Clock Sync

Three sync modes via the Sync dropdown:

- **Internal** — Web Worker clock only (default, no external clock processing)
- **Auto** — Starts with internal clock; auto-switches to external when MIDI clock (0xF8) detected; falls back to internal if clock lost (2s timeout)
- **External** — Waits for DAW Start (0xFA) message; follows external clock exclusively

`midi-clock.js` counts incoming 0xF8 ticks (6 per 16th-note step at 24 PPQN), estimates BPM from a rolling 24-tick window, and handles Start/Stop/Continue/Song Position Pointer. The engine's `genseq_continue()` resumes without resetting position (for MIDI Continue), and `genseq_set_position()` sets step/bar (for Song Position Pointer).

## Engine Bridge

`engine-bridge.js` wraps the WASM module:
- Loads via `createGenseqModule()` (Emscripten glue)
- Allocates `Genseq` struct with `_malloc`
- Reads output events directly from WASM memory using `Module.HEAPU8` at known offsets
- Exposes JS methods that map to the C API

## Musical Director (Opus 4.6)

- **Async, non-blocking** — if a call is pending or fails, engine continues with current params
- **Conversation history** — keeps last 10 exchanges so Opus tracks the musical arc
- **Triggers** — every 2-4 bars automatically, or immediately on voice/text command
- **Output** — JSON with `musical_intent`, `params`, `transition`, optional `suggestion`
- **Fallback** — `fallback-director.js` provides rule-based energy/silence/range mapping when API is unavailable

## API Key

Set via `VITE_ANTHROPIC_API_KEY` environment variable. Never hardcode.

## Input Modes

1. **Virtual Pads / Keyboard** — always available, primary fallback
2. **Web MIDI Input** — physical controller via Web MIDI API, port picker in UI
3. **Voice / Text Commands** — Web Speech API or text box, processed by Opus

## Performance Analyzer

8-second sliding window (~4 bars at 120 bpm). Extracts: notes/sec, avg velocity, velocity trend, pitch range, silence ratio. Fed to Opus and fallback director.

## Param Interpolator

Smooths parameter transitions over configurable number of bars. Linear interpolation with snap-to-target on final step to avoid float drift.

## UI Layout

- MIDI port picker (top)
- Pattern grid: 4 rows (drums/bass/melody/harmony) x 16 steps + animated playhead
- Opus intent display + suggestion panel
- Input pads (2-octave chromatic grid)
- Voice/text command input
- Transport controls: Play, Stop, BPM, Seed, Lock, Input mode toggle

## Reference

See `docs/overview.md` sections 6 (web app), 7 (AI director), 8 (build & run) for full details.
