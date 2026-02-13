# Conductr

Browser-based MIDI instrument that generates four tracks of real-time MIDI output,
driven by player input and shaped by an Opus 4.6 AI musical director.
No audio synthesis — connect to any DAW or synth via Web MIDI.

## Prerequisites

- C compiler (gcc or clang)
- [Emscripten](https://emscripten.org/) (`emcc` on PATH)
- Node.js 18+
- A Chromium-based browser (Web MIDI + Web Speech APIs)
- An [Anthropic API key](https://console.anthropic.com/) (optional — fallback director works without it)

## Quick Start

```bash
# 1. Build the C engine to WASM
cd engine
make wasm            # outputs web/public/wasm/genseq.{js,wasm}

# 2. Install web dependencies
cd ../web
npm install

# 3. Configure API key (optional)
cp .env.example .env
# Edit .env and paste your Anthropic key

# 4. Start dev server
npm run dev          # opens http://localhost:5173
```

Open the page in Chrome, pick a MIDI output port, and hit **Play**.

## MIDI Channel Map

| Channel | Track   |
|---------|---------|
| Ch 10   | Drums   |
| Ch 1    | Bass    |
| Ch 2    | Melody  |
| Ch 3    | Harmony |
| Ch 5    | User input echo |

## Project Structure

```
engine/   C library (libgenseq) — native + WASM builds
web/      Vite browser app — consumes WASM, outputs MIDI
docs/     Design doc (overview.md)
```

See `engine/CLAUDE.md` and `web/CLAUDE.md` for package-level details.

## License

[Apache 2.0](LICENSE)
