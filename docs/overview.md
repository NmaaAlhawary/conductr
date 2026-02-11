# Conductr — Development Guide

## 1. What Is Conductr?

Conductr is a browser-based instrument that generates four tracks of MIDI output in real time, driven by your input and shaped by an AI musical director.

**You play. Opus 4.6 listens, understands your musical intent, and reshapes the generative engine around you — like a bandleader directing a live ensemble.**

The system outputs MIDI via Web MIDI API. No audio synthesis — connect to any DAW, hardware synth, or softsynth for sound. Think of it as building an **intelligent MIDI controller**, not an instrument.

### What Makes It Special

- **Opus 4.6 as musical director** — not generating notes, but making high-level arrangement decisions (density, feel, scale, energy) based on your performance. It has musical opinions and can suggest ideas.
- **Voice and text commands** — say "make it funky" or "build to a climax" and Opus translates vague human intent into concrete parameter changes.
- **Portable C engine** — the generative core is pure C compiled to WASM. Same code can run on microcontrollers, iOS, or desktop.
- **Two input modes** — virtual keyboard pads and physical MIDI controller (via Web MIDI input).

---

## 2. Architecture Overview

### 2.1 Three Timescales

| Layer | Timescale | Runs Where |
|---|---|---|
| **libgenseq** (note generation) | Every step (~15ms at 120bpm) | WASM in browser, deterministic |
| **Performance Analyzer** (feature extraction) | Every 1–2 bars (~2–4 sec) | JavaScript |
| **Opus 4.6 Musical Director** (arrangement decisions) | Every 2–4 bars (~4–8 sec) or on voice command | API call, async |

The MIDI engine never waits for Opus. Opus shapes the *next* phrase, not the current note.

### 2.2 System Diagram

```
┌──────────────────────────────────────────────────────────────┐
│                      Browser Application                      │
│                                                              │
│  ┌─────────────┐  ┌────────────────────────┐                 │
│  │ Virtual Pads │  │ Text / Voice Command   │                 │
│  │ / Keyboard   │  │ (Web Speech API +      │                 │
│  │ / Web MIDI In│  │  Opus 4.6)             │                 │
│  └──────┬──────┘  └──────────┬─────────────┘                 │
│         │                    │                                │
│         └────────────────────┘                                │
│                    ▼                                          │
│          ┌─────────────────────┐                              │
│          │ Performance Analyzer │                              │
│          │ (JS, every 1-2 bars) │                              │
│          │                     │                              │
│          │ Extracts:           │                              │
│          │ - note density      │                              │
│          │ - avg velocity      │                              │
│          │ - velocity trend    │                              │
│          │ - pitch range       │                              │
│          │ - silence ratio     │                              │
│          │ - detected key      │                              │
│          │ - rhythmic pattern  │                              │
│          └────────┬────────────┘                              │
│                   │                                           │
│          ┌────────▼─────────────┐                             │
│          │  Opus 4.6 Musical    │                             │
│          │  Director (async,    │                             │
│          │  every ~2-4 bars OR  │                             │
│          │  on voice/text cmd)  │                             │
│          │                      │                             │
│          │  In:  performance    │                             │
│          │  Out: engine params  │                             │
│          │     + musical intent │                             │
│          │     + suggestion     │                             │
│          └────────┬─────────────┘                             │
│                   │                                           │
│          ┌────────▼─────────────┐                             │
│          │  Param Interpolator  │                             │
│          │  (JS) — smooth       │                             │
│          │  transition over     │                             │
│          │  N bars              │                             │
│          └────────┬─────────────┘                             │
│                   │                                           │
│          ┌────────▼─────────────┐                             │
│          │  libgenseq (C→WASM)  │                             │
│          │  Deterministic engine │                             │
│          │  Microsecond latency │                             │
│          │  ~3.6 KB state       │                             │
│          └────────┬─────────────┘                             │
│                   │                                           │
│          ┌────────▼─────────────┐                             │
│          │  Web MIDI API Output │                             │
│          │                      │                             │
│          │  Ch 10: Drums        │                             │
│          │  Ch 1:  Bass         │                             │
│          │  Ch 2:  Melody       │                             │
│          │  Ch 3:  Harmony      │                             │
│          └────────┬─────────────┘                             │
│                   │                                           │
│          ┌────────▼─────────────┐                             │
│          │  Visual UI           │                             │
│          │  - Live pattern grid │                             │
│          │  - Opus intent text  │                             │
│          │  - Energy indicator  │                             │
│          │  - Track activity    │                             │
│          │  - MIDI port picker  │                             │
│          └──────────────────────┘                             │
└──────────────────────────────────────────────────────────────┘
         │
         ▼  (MIDI over USB / virtual port)
┌────────────────────────────┐
│  External (user's choice)  │
│  - DAW (Ableton, Logic)    │
│  - Hardware synth          │
│  - Softsynth (Pianoteq)   │
│  - MIDI monitor            │
└────────────────────────────┘
```

### 2.3 Monorepo Structure

The repository contains two independent packages with no top-level build orchestrator:

- **`engine/`** — Pure C library with its own `Makefile`. Builds natively for testing or to WASM via Emscripten.
- **`web/`** — Browser application with its own `package.json`. Uses Vite for dev server and bundling. Consumes the WASM build output from `engine/`.

Each package is built independently. There is no top-level `package.json` or `Makefile`.

---

## 3. MIDI Design

### 3.1 Channel Assignment

```
Channel 10: Drums     (GM standard: drum kit on ch10)
Channel 1:  Bass
Channel 2:  Melody
Channel 3:  Harmony
Channel 5:  User input echo (optional — pass-through of what the user plays)
```

### 3.2 Web MIDI Output

```js
// Request MIDI access
const midi = await navigator.requestMIDIAccess();

// Let user select output port
const outputs = Array.from(midi.outputs.values());
// Show picker UI → user selects their DAW / synth / virtual port

// Send note-on
function sendNoteOn(channel, note, velocity) {
    const status = 0x90 | (channel & 0x0F);
    selectedOutput.send([status, note, velocity]);
}

// Send note-off
function sendNoteOff(channel, note) {
    const status = 0x80 | (channel & 0x0F);
    selectedOutput.send([status, note, 0]);
}

// CC for expression (Opus can control filter, mod, etc.)
function sendCC(channel, cc, value) {
    const status = 0xB0 | (channel & 0x0F);
    selectedOutput.send([status, cc, value]);
}
```

### 3.3 Web MIDI Input

```js
// Listen for input from physical MIDI controller
midi.inputs.forEach(input => {
    input.onmidimessage = (msg) => {
        const [status, note, velocity] = msg.data;
        if ((status & 0xF0) === 0x90 && velocity > 0) {
            // Note-on → feed to engine
            wasmModule._genseq_feed_note(seqPtr, note, velocity);
            // Also feed to Performance Analyzer
            analyzer.recordNote(note, velocity, performance.now());
        }
    };
});
```

### 3.4 Why MIDI Output (Not Audio)

- **Audio quality is the user's choice** — use any synth, any sound design
- **Dramatically reduces scope** — no audio synthesis, no sample loading, no latency management
- **Professional workflow** — record MIDI in DAW, edit later, swap sounds
- **Demo flexibility** — use high-quality softsynths for impressive sound
- **True to concept** — this is a MIDI controller/sequencer, not a synthesizer

---

## 4. The C Engine (libgenseq)

### 4.1 Data Structures

#### Musical Context (Shared State)

```c
#define MAX_STEPS 64
#define MAX_CHORD_TONES 4
#define PPQN 24

typedef struct {
    uint8_t  root_note;       // 0-11 (C=0, C#=1, ... B=11)
    uint16_t scale_mask;      // 12-bit bitmask
    uint8_t  chord_tones[MAX_CHORD_TONES];
    uint8_t  num_chord_tones;

    uint16_t bpm;
    uint8_t  step;            // Current step (0 to steps_per_bar-1)
    uint8_t  steps_per_bar;   // Typically 16
    uint8_t  swing_amount;    // 0-127
    uint16_t bar_count;
} GenseqContext;
```

**Scale mask encoding:**

```
Major:       0b101011010101  (0xAB5)
Minor:       0b010110101101  (0x5AD)
Dorian:      0b010110110101  (0x5B5)
Mixolydian:  0b010101101011  (0x56B)
Pentatonic:  0b001010010101  (0x295)
Blues:       0b011010011101  (0x69D)
```

To check if MIDI note N is in scale: `scale_mask & (1 << (N % 12))`

#### MIDI Event

```c
#define GENSEQ_FLAG_ACCENT  0x01
#define GENSEQ_FLAG_TIE     0x02
#define GENSEQ_FLAG_SLIDE   0x04

typedef struct {
    uint8_t note;       // MIDI note 0-127 (0 = rest)
    uint8_t velocity;   // 0-127 (0 = note-off / rest)
    uint8_t step;       // Position in pattern
    uint8_t duration;   // Length in steps
    uint8_t flags;      // Bitfield: accent, tie, slide
} GenseqEvent;
```

#### Track Pattern

```c
typedef struct {
    GenseqEvent events[MAX_STEPS];
    uint8_t     length;       // Active pattern length (1-64)
    uint8_t     channel;      // MIDI channel 0-15
    uint8_t     octave_base;  // Base octave
    uint8_t     note_range;   // Semitones above base
} GenseqPattern;
```

#### Generator Parameters

```c
// --- Drum generator ---
#define MAX_DRUM_LAYERS 4

typedef struct {
    uint8_t note;           // MIDI note (36=kick, 38=snare, 42=hat, 46=open hat)
    uint8_t hits;           // Euclidean K
    uint8_t steps;          // Euclidean N
    uint8_t rotation;       // Pattern rotation
    uint8_t velocity_base;
    uint8_t accent_mask;
} GenseqDrumLayer;

typedef struct {
    GenseqDrumLayer layers[MAX_DRUM_LAYERS];
    uint8_t         num_layers;
    uint8_t         density;     // 0-127
} GenseqDrumParams;

// --- Bass generator ---
#define GENSEQ_BASS_REST    0
#define GENSEQ_BASS_NOTE    1
#define GENSEQ_BASS_TIE     2
#define GENSEQ_BASS_ACCENT  3

typedef struct {
    uint8_t rhythm_template;    // Index into template library
    uint8_t movement;           // 0=pedal, 127=walking
    uint8_t density;            // 0-127
    uint8_t degree_weights[7];  // Probability per scale degree
} GenseqBassParams;

// --- Melody generator ---
typedef struct {
    uint8_t density;         // 0-127 (higher = more notes)
    uint8_t complexity;      // 0-127 (interval size tendency)
    uint8_t range_low;       // Lowest scale degree
    uint8_t range_high;      // Highest scale degree
    uint8_t phrase_length;   // Steps before resolution (4, 8, 16)
} GenseqMelodyParams;

// --- Harmony generator ---
#define GENSEQ_HARMONY_ABOVE  0
#define GENSEQ_HARMONY_BELOW  1

typedef struct {
    uint8_t interval;       // Scale degrees offset (2=third, 4=fifth)
    uint8_t mode;           // ABOVE or BELOW
    uint8_t thin_rhythm;    // 0=same as melody, 1=strong beats only
} GenseqHarmonyParams;
```

#### Generator Internal State

```c
typedef struct {
    int8_t  direction;          // -1, 0, +1
    uint8_t steps_in_direction;
    int8_t  current_degree;
    int8_t  prev_interval;
} GenseqMelodyState;

typedef struct {
    int8_t  current_degree;
    uint8_t prev_note;
} GenseqBassState;
```

#### Main Engine Instance

```c
#define GENSEQ_TRACK_DRUMS   0
#define GENSEQ_TRACK_BASS    1
#define GENSEQ_TRACK_MELODY  2
#define GENSEQ_TRACK_HARMONY 3
#define GENSEQ_NUM_TRACKS    4

typedef struct {
    GenseqContext       context;

    // Double-buffered patterns
    GenseqPattern       patterns[GENSEQ_NUM_TRACKS];
    GenseqPattern       next_patterns[GENSEQ_NUM_TRACKS];
    uint8_t             pattern_ready[GENSEQ_NUM_TRACKS];

    // Generator parameters (set by Opus or manually)
    GenseqDrumParams    drum_params;
    GenseqBassParams    bass_params;
    GenseqMelodyParams  melody_params;
    GenseqHarmonyParams harmony_params;

    // Generator internal state
    GenseqMelodyState   melody_state;
    GenseqBassState     bass_state;

    // PRNG
    uint32_t            rng_seed;

    // Output buffer
    GenseqEvent         output_buffer[GENSEQ_NUM_TRACKS * 2];
    uint8_t             output_count;

    // Flags
    uint8_t             regenerate_flags;
    uint8_t             lock_flags;      // Locked tracks don't auto-regenerate
    uint8_t             running;
} Genseq;
```

**Memory budget:**

```
Total static memory: ~3.6 KB
  Context:           ~16 bytes
  Patterns (×8):     ~2,640 bytes
  Params:            ~80 bytes
  State:             ~16 bytes
  Templates:         ~768 bytes
  Output buffer:     ~48 bytes
  PRNG:              4 bytes
```

### 4.2 Algorithms

#### Drum Generator — Euclidean Rhythms

Distributes K hits across N steps as evenly as possible (Bjorklund's algorithm).

**Known musical patterns:**

```
E(3,8)  = [x..x..x.]       Cuban tresillo
E(5,8)  = [x.xx.xx.]       Cinquillo
E(4,16) = [x...x...x...x.] Four-on-the-floor
E(5,16) = [x..x..x..x..x.]
E(7,16) = [x.x.x.xx.x.x.x] Busy hi-hat
```

**Algorithm (Bresenham-style):**

```
euclidean_rhythm(hits, steps, output[]):
    bucket = 0
    for i in 0..steps:
        bucket += hits
        if bucket >= steps:
            bucket -= steps
            output[i] = 1
        else:
            output[i] = 0
```

**Full drum generation:**

```
drum_generate(context, params, pattern):
    for each layer (kick, snare, hat, perc):
        1. Compute Euclidean pattern: E(layer.hits, layer.steps)
        2. Rotate pattern left by layer.rotation
        3. For each active step:
           - note = layer.note
           - velocity = layer.velocity_base
           - Apply metric accent:
             beat 1       → +20
             beat 3       → +10
             offbeats     → -10
             subdivisions → -20
           - Add jitter: ±(0 to 8) via PRNG
           - Clamp 1-127
        4. Write events to pattern
```

Rotation is key to variety — same pattern rotated 1–2 steps sounds completely different.

#### Bass Generator — Template + Scale Constraint

**Rhythm templates (predefined library):**

```
Index 0 "whole":         [A . . . . . . . . . . . . . . .]
Index 1 "half":          [A . . . . . . . N . . . . . . .]
Index 2 "quarter":       [A . . . N . . . N . . . N . . .]
Index 3 "root_fifth":    [A . N . A . N .] (8-step, loops)
Index 4 "eighth":        [N N N N N N N N N N N N N N N N]
Index 5 "syncopated_1":  [A . . N . . A . . N . . A . . .]
Index 6 "syncopated_2":  [A . N . . N . . A . N . . N . .]
Index 7 "offbeat":       [. N . N . N . N . N . N . N . N]

A = accent, N = normal note, . = rest/tie
```

**Pitch selection:**

```
bass_pitch_select(context, state, params, is_strong_beat):
    if is_strong_beat:
        degree = weighted_random([0, 4, 2], [60, 30, 10])
    else:
        if movement < 40:   → pedal on root (degree = 0)
        if movement < 100:  → step toward next strong-beat target
        else:               → walking: stepwise ±1

    note = scale_degree_to_midi(root, scale_mask, degree, octave_base)
    return note
```

#### Melody Generator — Constrained Random Walk

Core principle: melody is contour (shape) controlled by chord-tone gravity.

```
melody_generate_note(context, state, params, step):

    // 1. Rest decision
    if random() % 128 > params.density → REST

    // 2. Phrase boundary → resolve to nearest chord tone
    if step % phrase_length == phrase_length - 1:
        snap to nearest chord tone, return

    // 3. Direction management
    if steps_in_direction >= 3: reverse 80%
    if steps_in_direction >= 2: reverse 50%
    else: reverse 20%

    // 4. Interval (gap-fill principle)
    if |prev_interval| >= 3:
        interval = 1 (step back, 70%)
    else:
        weighted: 1=50%, 2=25%, 3=15%, 4+=10%×complexity

    // 5. Apply direction, bounce off range boundaries
    new_degree = current + (interval × direction)
    clamp to [range_low, range_high], reverse if needed

    // 6. Chord-tone gravity on strong beats
    if strong beat AND within 1 step of chord tone → snap

    // 7. Convert to MIDI note
    return scale_degree_to_midi(root, scale_mask, new_degree, octave)
```

#### Harmony Generator — Diatonic Offset

```
harmony_generate(melody_pattern, context, params, output):
    for each step:
        if melody rests → rest
        if thin_rhythm AND weak beat → rest

        mel_degree = midi_to_scale_degree(melody_note, root, scale_mask)
        harm_degree = mel_degree + interval (or - if BELOW)

        // Diatonic: third above C=E, above D=F, above E=G (auto)
        harm_note = scale_degree_to_midi(root, scale_mask, harm_degree, octave)
        velocity = melody_velocity - 10
```

### 4.3 Utility Functions

#### Scale Degree ↔ MIDI

```
scale_degree_to_midi(root, scale_mask, degree, octave):
    notes_in_scale = popcount(scale_mask)
    oct_offset = floor_div(degree, notes_in_scale)
    deg_within = degree mod notes_in_scale (positive)
    semitone = nth_set_bit(scale_mask, deg_within)
    return root + semitone + (octave + oct_offset) * 12
```

#### Quantize to Scale

```
nearest_in_scale(note, root, scale_mask):
    pc = (note - root) mod 12
    if scale_mask & (1 << pc): return note
    for offset in [1,-1,2,-2,3,-3,4,-4,5,-5,6]:
        if scale_mask & (1 << ((pc+offset) mod 12)):
            return note + offset
```

#### Nearest Chord Tone

```
nearest_chord_tone(degree, chord_tones[], count):
    return chord_tones[i] with minimum |degree - chord_tones[i]|
```

#### PRNG (xorshift32)

```
pseudo_random(seed_ptr):
    x = *seed_ptr
    x ^= x << 13; x ^= x >> 17; x ^= x << 5
    *seed_ptr = x
    return x
```

Deterministic: same seed = same pattern. Enables "lock this pattern."

### 4.4 Public C API

```c
// --- Lifecycle ---
void genseq_init(Genseq *seq, uint32_t seed);
void genseq_reset(Genseq *seq);

// --- Configuration ---
void genseq_set_bpm(Genseq *seq, uint16_t bpm);
void genseq_set_time_signature(Genseq *seq, uint8_t steps_per_bar);
void genseq_set_swing(Genseq *seq, uint8_t amount);
void genseq_set_scale(Genseq *seq, uint8_t root, uint16_t scale_mask);
void genseq_set_chord(Genseq *seq, const uint8_t *chord_tones, uint8_t count);

// --- Input ---
void genseq_feed_note(Genseq *seq, uint8_t note, uint8_t velocity);
void genseq_feed_chord(Genseq *seq, const uint8_t *notes, uint8_t count);

// --- Transport ---
void genseq_start(Genseq *seq);
void genseq_stop(Genseq *seq);

// --- Tick ---
uint8_t genseq_tick(Genseq *seq);

// --- Output ---
const GenseqEvent *genseq_get_events(Genseq *seq, uint8_t *count);
const GenseqEvent *genseq_get_track_event(Genseq *seq, uint8_t track, uint8_t step);

// --- Per-track parameters ---
GenseqDrumParams    *genseq_drum_params(Genseq *seq);
GenseqBassParams    *genseq_bass_params(Genseq *seq);
GenseqMelodyParams  *genseq_melody_params(Genseq *seq);
GenseqHarmonyParams *genseq_harmony_params(Genseq *seq);

// --- Pattern control ---
void genseq_regenerate(Genseq *seq, uint8_t track_mask);
void genseq_lock_pattern(Genseq *seq, uint8_t track_mask);
void genseq_unlock_pattern(Genseq *seq, uint8_t track_mask);
void genseq_set_seed(Genseq *seq, uint32_t seed);
```

### 4.5 Tick Loop

Internal flow of `genseq_tick`:

```
genseq_tick(seq):
    1. if not running → return 0

    2. Advance step:
       step = (step + 1) % steps_per_bar
       if step == 0 → bar_count++

    3. Regeneration check:
       for each track with regenerate flag AND not locked:
           generate into next_patterns[track]
           set pattern_ready[track] = 1
       clear regenerate_flags

    4. Pattern swap (at bar boundary):
       if step == 0:
           for each track where pattern_ready:
               swap patterns ↔ next_patterns
               clear pattern_ready

    5. Collect output:
       output_count = 0
       for each track:
           event = patterns[track].events[step]
           if event.velocity > 0:
               output_buffer[output_count++] = event (with channel)

    6. return output_count
```

### 4.6 Usage Example

```c
static Genseq seq;

void setup(void) {
    genseq_init(&seq, 42);
    genseq_set_bpm(&seq, 120);
    genseq_set_scale(&seq, 0, 0x0AB5);  // C major

    GenseqDrumParams *drums = genseq_drum_params(&seq);
    drums->layers[0] = (GenseqDrumLayer){
        .note=36, .hits=4, .steps=16, .rotation=0, .velocity_base=100
    };
    drums->layers[1] = (GenseqDrumLayer){
        .note=38, .hits=4, .steps=16, .rotation=4, .velocity_base=90
    };
    drums->layers[2] = (GenseqDrumLayer){
        .note=42, .hits=7, .steps=16, .rotation=0, .velocity_base=70
    };
    drums->num_layers = 3;

    GenseqMelodyParams *mel = genseq_melody_params(&seq);
    mel->density = 80;  mel->complexity = 60;
    mel->range_low = 0; mel->range_high = 14;
    mel->phrase_length = 8;

    genseq_start(&seq);
}

void on_step_tick(void) {
    uint8_t count = genseq_tick(&seq);
    uint8_t n;
    const GenseqEvent *events = genseq_get_events(&seq, &n);
    for (uint8_t i = 0; i < n; i++) {
        midi_send_note_on(events[i].channel, events[i].note, events[i].velocity);
    }
}
```

---

## 5. WASM Compilation

### 5.1 Emscripten Build

From the `engine/` directory, compile all C sources into a single WASM module. Output goes to `web/public/wasm/`.

```bash
source ~/emsdk/emsdk_env.sh

emcc src/*.c \
    -I include \
    -O2 \
    -s EXPORTED_FUNCTIONS="[ \
        '_genseq_init', '_genseq_tick', '_genseq_start', '_genseq_stop', \
        '_genseq_feed_note', '_genseq_set_bpm', '_genseq_set_scale', \
        '_genseq_set_swing', '_genseq_regenerate', '_genseq_set_seed', \
        '_genseq_drum_params', '_genseq_bass_params', \
        '_genseq_melody_params', '_genseq_harmony_params', \
        '_malloc', '_free' \
    ]" \
    -s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8']" \
    -s MODULARIZE=1 \
    -s EXPORT_NAME="createGenseqModule" \
    -s TOTAL_MEMORY=65536 \
    -o ../web/public/wasm/genseq.js
```

This produces two files: `genseq.js` (Emscripten glue) and `genseq.wasm`.

### 5.2 Exported Functions

All functions marked `EMSCRIPTEN_KEEPALIVE` in the C source:

```c
EMSCRIPTEN_KEEPALIVE void    genseq_init(Genseq *seq, uint32_t seed);
EMSCRIPTEN_KEEPALIVE uint8_t genseq_tick(Genseq *seq);
EMSCRIPTEN_KEEPALIVE void    genseq_feed_note(Genseq *seq, uint8_t note, uint8_t vel);
EMSCRIPTEN_KEEPALIVE void    genseq_set_scale(Genseq *seq, uint8_t root, uint16_t mask);
EMSCRIPTEN_KEEPALIVE void    genseq_set_bpm(Genseq *seq, uint16_t bpm);
EMSCRIPTEN_KEEPALIVE void    genseq_set_swing(Genseq *seq, uint8_t amount);
EMSCRIPTEN_KEEPALIVE void    genseq_start(Genseq *seq);
EMSCRIPTEN_KEEPALIVE void    genseq_stop(Genseq *seq);
EMSCRIPTEN_KEEPALIVE void    genseq_regenerate(Genseq *seq, uint8_t track_mask);
EMSCRIPTEN_KEEPALIVE void    genseq_set_seed(Genseq *seq, uint32_t seed);
EMSCRIPTEN_KEEPALIVE GenseqDrumParams    *genseq_drum_params(Genseq *seq);
EMSCRIPTEN_KEEPALIVE GenseqBassParams    *genseq_bass_params(Genseq *seq);
EMSCRIPTEN_KEEPALIVE GenseqMelodyParams  *genseq_melody_params(Genseq *seq);
EMSCRIPTEN_KEEPALIVE GenseqHarmonyParams *genseq_harmony_params(Genseq *seq);
```

JavaScript reads the output buffer directly from WASM memory using `Module.HEAPU8` at known offsets.

### 5.3 JavaScript Bridge

```js
class GenseqEngine {
    constructor() {
        this.module = null;
        this.seqPtr = null;
    }

    async init(seed = 42) {
        this.module = await createGenseqModule();
        // Allocate Genseq struct in WASM memory
        this.seqPtr = this.module._malloc(GENSEQ_STRUCT_SIZE);
        this.module._genseq_init(this.seqPtr, seed);
    }

    tick() {
        const count = this.module._genseq_tick(this.seqPtr);
        // Read events from WASM memory
        const events = [];
        for (let i = 0; i < count; i++) {
            const offset = this.seqPtr + OUTPUT_BUFFER_OFFSET + (i * EVENT_SIZE);
            events.push({
                note: this.module.HEAPU8[offset],
                velocity: this.module.HEAPU8[offset + 1],
                channel: this.module.HEAPU8[offset + 2],
                duration: this.module.HEAPU8[offset + 3],
            });
        }
        return events;
    }

    feedNote(note, velocity) {
        this.module._genseq_feed_note(this.seqPtr, note, velocity);
    }

    // Parameter setters that map to C API
    setDrumDensity(value) { /* write to WASM memory at known offset */ }
    setBassMovement(value) { /* ... */ }
    setMelodyComplexity(value) { /* ... */ }
    // ... etc
}
```

---

## 6. Web Application

### 6.1 Timing Architecture

MIDI timing is critical. Browser `setInterval` is unreliable. Use a Web Worker for the tick clock:

```js
// clock-worker.js — high-priority tick clock
let intervalId = null;
let tickIntervalMs = 15.625;  // 16th note at 120bpm

self.onmessage = (e) => {
    if (e.data.type === 'start') {
        tickIntervalMs = e.data.intervalMs;
        intervalId = setInterval(() => {
            self.postMessage({ type: 'tick' });
        }, tickIntervalMs);
    }
    if (e.data.type === 'stop') {
        clearInterval(intervalId);
    }
    if (e.data.type === 'setBpm') {
        clearInterval(intervalId);
        tickIntervalMs = (60000 / e.data.bpm) / 4;  // 16th note interval
        intervalId = setInterval(() => {
            self.postMessage({ type: 'tick' });
        }, tickIntervalMs);
    }
};

// main thread
const clockWorker = new Worker('clock-worker.js');
clockWorker.onmessage = (e) => {
    if (e.data.type === 'tick') {
        const events = engine.tick();
        for (const event of events) {
            midiOutput.sendNoteOn(event.channel, event.note, event.velocity);
            // Schedule note-off
            setTimeout(() => {
                midiOutput.sendNoteOff(event.channel, event.note);
            }, event.duration * tickIntervalMs);
        }
    }
};
```

For tighter timing, use `AudioContext.currentTime` as the reference clock and schedule MIDI events slightly ahead.

### 6.2 Input Modes

**Mode 1: Virtual Pads / Computer Keyboard**
- On-screen grid of pads mapped to MIDI notes (chromatic or scale-locked)
- Computer keyboard: Z–M row = lower octave, Q–P row = upper octave
- Click/touch sends note-on, release sends note-off
- Always available, primary fallback

**Mode 2: Web MIDI Input (Physical Controller)**
- User connects USB MIDI controller
- Web MIDI API routes input directly to engine
- Best for actual musical performance
- MIDI port picker in UI

**Mode 3: Text / Voice Commands**
- Text input box: type "make it funky" → Opus processes → params change
- Web Speech API: speak commands hands-free
- This is the uniquely-Opus feature

### 6.3 Performance Analyzer

```js
class PerformanceAnalyzer {
    constructor() {
        this.noteHistory = [];       // {note, velocity, timestamp}
        this.windowDuration = 8000;  // 8 seconds (~4 bars at 120bpm)
    }

    recordNote(note, velocity, timestamp) {
        this.noteHistory.push({ note, velocity, timestamp });
        // Trim old notes
        const cutoff = timestamp - this.windowDuration;
        this.noteHistory = this.noteHistory.filter(n => n.timestamp > cutoff);
    }

    analyze() {
        const now = performance.now();
        const window = this.noteHistory;

        if (window.length === 0) {
            return {
                notes_per_second: 0,
                avg_velocity: 0,
                velocity_trend: "stable",
                pitch_range_semitones: 0,
                silence_ratio: 1.0,
            };
        }

        const duration = (now - window[0].timestamp) / 1000;
        const nps = window.length / Math.max(duration, 0.1);

        const velocities = window.map(n => n.velocity);
        const avgVel = velocities.reduce((a, b) => a + b, 0) / velocities.length;

        // Velocity trend: compare first half to second half
        const mid = Math.floor(velocities.length / 2);
        const firstHalf = velocities.slice(0, mid);
        const secondHalf = velocities.slice(mid);
        const avgFirst = firstHalf.reduce((a, b) => a + b, 0) / (firstHalf.length || 1);
        const avgSecond = secondHalf.reduce((a, b) => a + b, 0) / (secondHalf.length || 1);
        const trend = avgSecond - avgFirst > 10 ? "increasing"
                    : avgFirst - avgSecond > 10 ? "decreasing" : "stable";

        const notes = window.map(n => n.note);
        const pitchRange = Math.max(...notes) - Math.min(...notes);

        // Silence: time since last note
        const timeSinceLast = (now - window[window.length - 1].timestamp) / 1000;
        const silenceRatio = timeSinceLast / (this.windowDuration / 1000);

        return {
            notes_per_second: Math.round(nps * 10) / 10,
            avg_velocity: Math.round(avgVel),
            velocity_trend: trend,
            pitch_range_semitones: pitchRange,
            lowest_note: Math.min(...notes),
            highest_note: Math.max(...notes),
            silence_ratio: Math.round(silenceRatio * 100) / 100,
        };
    }
}
```

### 6.4 Parameter Interpolation

```js
class ParamInterpolator {
    constructor() {
        this.current = {};
        this.target = {};
        this.stepsRemaining = 0;
        this.deltas = {};
    }

    setTarget(newParams, transitionSteps) {
        this.target = { ...newParams };
        this.stepsRemaining = transitionSteps;
        this.deltas = {};

        for (const key of Object.keys(newParams)) {
            if (typeof newParams[key] === 'number' && this.current[key] !== undefined) {
                this.deltas[key] = (newParams[key] - this.current[key]) / transitionSteps;
            }
        }
    }

    tick() {
        if (this.stepsRemaining <= 0) return this.current;

        for (const key of Object.keys(this.deltas)) {
            this.current[key] += this.deltas[key];
        }
        this.stepsRemaining--;

        if (this.stepsRemaining === 0) {
            // Snap to target to avoid floating point drift
            Object.assign(this.current, this.target);
        }

        return this.current;
    }
}
```

### 6.5 UI Components

```
┌──────────────────────────────────────────────────────┐
│  CONDUCTR                          [MIDI Out: ▼]    │
├──────────────────────────────────────────────────────┤
│                                                      │
│  ┌──────────────────────────────────────────────┐    │
│  │  Pattern Visualization (4 rows × 16 steps)   │    │
│  │                                              │    │
│  │  Drums:   [●  ●  ○  ●  ○  ●  ●  ○  ...]   │    │
│  │  Bass:    [●  ○  ○  ●  ○  ○  ●  ○  ...]   │    │
│  │  Melody:  [●  ○  ●  ○  ●  ●  ○  ●  ...]   │    │
│  │  Harmony: [●  ○  ●  ○  ●  ●  ○  ●  ...]   │    │
│  │                    ▲ playhead                 │    │
│  └──────────────────────────────────────────────┘    │
│                                                      │
│  ┌─────────────────────┐  ┌──────────────────────┐   │
│  │  Opus Intent:       │  │  Suggestion:          │   │
│  │  "Building energy — │  │  "Try holding a       │   │
│  │   adding syncopation│  │   sustained chord —   │   │
│  │   and drive"        │  │   I'll open up the   │   │
│  │                     │  │   melody"            │   │
│  └─────────────────────┘  └──────────────────────┘   │
│                                                      │
│  ┌──────────────────────────────────────────────┐    │
│  │  Input Pads (2 octave grid)                   │    │
│  │  [C][C#][D][D#][E][F][F#][G][G#][A][A#][B]  │    │
│  │  [C][C#][D][D#][E][F][F#][G][G#][A][A#][B]  │    │
│  └──────────────────────────────────────────────┘    │
│                                                      │
│  ┌──────────────────────────────────────────────┐    │
│  │  Voice Command: [Speak]  or type: [________] │    │
│  └──────────────────────────────────────────────┘    │
│                                                      │
│  [Play] [Stop] BPM:[120] Seed:[42] [Lock]           │
│  Input: [Pads] [MIDI]                                │
└──────────────────────────────────────────────────────┘
```

---

## 7. AI Musical Director (Opus 4.6)

### 7.1 Role and Design Philosophy

Opus operates at the **arrangement level**, not the note level. It receives a summary of the performer's recent playing and outputs parameter changes for the generative engine. It also accepts natural language commands ("make it funky", "build to a climax").

Key constraints:
- **Async** — API calls happen in the background every 2–4 bars or on voice/text command
- **Never blocks the engine** — if a call is pending or fails, the engine continues with current parameters
- **Shapes the next phrase, not the current note** — latency is musically invisible

### 7.2 System Prompt

```
You are the musical director of a live generative MIDI band called
Conductr. You manage four tracks: drums, bass, melody, and harmony.

You receive two types of input:

1. PERFORMANCE DATA (automatic, every ~4 bars):
   JSON describing the performer's recent playing — note density,
   velocity, pitch range, detected key, silence duration, current
   engine parameters, and bars elapsed.

2. VERBAL DIRECTIONS (from the performer):
   Natural language like "make it funky", "strip it down to just
   drums", "switch to minor", "build tension", "double time",
   "jazz feel", "drop the bass".

YOUR OUTPUT must be valid JSON with this structure:
{
  "musical_intent": "Brief description of your arrangement decision
                     (shown to audience during performance)",
  "params": {
    "drum_density": 0-127,
    "drum_kick_hits": 1-8,
    "drum_kick_rotation": 0-15,
    "drum_snare_hits": 1-8,
    "drum_snare_rotation": 0-15,
    "drum_hat_hits": 1-16,
    "drum_hat_rotation": 0-15,
    "bass_template": 0-7,
    "bass_movement": 0-127,
    "bass_density": 0-127,
    "melody_density": 0-127,
    "melody_complexity": 0-127,
    "melody_range_high": 7-21,
    "melody_phrase_length": 4|8|16,
    "harmony_interval": 2|3|4|5,
    "harmony_mode": "above"|"below",
    "harmony_thin": true|false,
    "swing": 0-127,
    "scale": "major"|"minor"|"dorian"|"mixolydian"|"pentatonic"|"blues",
    "track_mute": [false, false, false, false]
  },
  "transition": "immediate"|"gradual_2bars"|"gradual_4bars",
  "suggestion": "Optional suggestion for the performer"
}

RULES:
- Changes should be MUSICAL — don't make random jumps. Think like a
  seasoned session musician.
- Match the performer's energy. If they're playing soft, don't blast
  full density.
- Create contrast and development over time. If the arrangement has
  been static for 8+ bars, suggest evolution.
- Use track_mute strategically for arranging (e.g., drop melody to
  feature the bass solo).
- The "suggestion" field is optional — use it to suggest musical
  ideas to the performer (e.g., "Try playing sustained chords — I'll
  open up the melody"). Only suggest when you have a genuinely
  interesting musical idea.
- Prefer gradual transitions for energy changes, immediate for
  genre/feel shifts.
- You ONLY output JSON. No markdown, no explanation outside the JSON.
```

### 7.3 Input Schemas

**Performance data (automatic, every ~4 bars):**

```json
{
  "type": "performance_update",
  "window_bars": 4,
  "performance": {
    "notes_per_second": 3.2,
    "avg_velocity": 95,
    "velocity_trend": "increasing",
    "pitch_range_semitones": 18,
    "lowest_note": 48,
    "highest_note": 66,
    "detected_root": "C",
    "detected_scale": "minor",
    "silence_ratio": 0.15,
    "rhythmic_regularity": 0.7,
    "total_bars_elapsed": 24,
    "bars_since_param_change": 6
  },
  "current_params": {
    "drum_density": 80,
    "bass_movement": 60,
    "melody_density": 70,
    "melody_complexity": 50,
    "swing": 30,
    "scale": "minor"
  }
}
```

**Voice/text command:**

```json
{
  "type": "verbal_direction",
  "command": "make it funky, drop the melody",
  "current_params": { "..." },
  "performance_summary": { "..." }
}
```

### 7.4 Output Schema

```json
{
  "musical_intent": "Brief description shown to audience",
  "params": {
    "drum_density": "0-127",
    "drum_kick_hits": "1-8",
    "drum_kick_rotation": "0-15",
    "drum_snare_hits": "1-8",
    "drum_snare_rotation": "0-15",
    "drum_hat_hits": "1-16",
    "drum_hat_rotation": "0-15",
    "bass_template": "0-7",
    "bass_movement": "0-127",
    "bass_density": "0-127",
    "melody_density": "0-127",
    "melody_complexity": "0-127",
    "melody_range_high": "7-21",
    "melody_phrase_length": "4|8|16",
    "harmony_interval": "2|3|4|5",
    "harmony_mode": "above|below",
    "harmony_thin": "true|false",
    "swing": "0-127",
    "scale": "major|minor|dorian|mixolydian|pentatonic|blues",
    "track_mute": "[bool, bool, bool, bool]"
  },
  "transition": "immediate|gradual_2bars|gradual_4bars",
  "suggestion": "Optional suggestion for the performer"
}
```

### 7.5 Integration

The `MusicalDirector` class manages the API connection. The API key is configured via environment variable (e.g., `VITE_ANTHROPIC_API_KEY`) and never hardcoded.

```js
class MusicalDirector {
    constructor(apiEndpoint) {
        this.apiEndpoint = apiEndpoint;
        this.conversationHistory = [];  // Maintains musical context
        this.pendingCall = false;
    }

    async getDirection(input) {
        if (this.pendingCall) return null;  // Don't stack calls
        this.pendingCall = true;

        this.conversationHistory.push({
            role: "user",
            content: JSON.stringify(input)
        });

        // Keep last 10 exchanges for context
        // (Opus remembers the musical arc of the performance)
        if (this.conversationHistory.length > 20) {
            this.conversationHistory = this.conversationHistory.slice(-20);
        }

        try {
            const response = await fetch(this.apiEndpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    model: "claude-opus-4-6",
                    max_tokens: 500,
                    system: MUSICAL_DIRECTOR_SYSTEM_PROMPT,
                    messages: this.conversationHistory
                })
            });

            const data = await response.json();
            const text = data.content[0].text;
            const params = JSON.parse(text);

            this.conversationHistory.push({
                role: "assistant",
                content: text
            });

            return params;
        } catch (err) {
            console.error("Opus call failed:", err);
            return null;  // Engine continues with current params
        } finally {
            this.pendingCall = false;
        }
    }
}
```

### 7.6 Fallback Director

Simple rule-based mapper that ensures the system always works when the API is unavailable:

```js
function fallbackDirector(performance, currentParams) {
    const params = { ...currentParams };

    // Energy mapping
    if (performance.avg_velocity > 100) {
        params.drum_density = Math.min(127, params.drum_density + 10);
        params.melody_density = Math.min(127, params.melody_density + 10);
    } else if (performance.avg_velocity < 50) {
        params.drum_density = Math.max(20, params.drum_density - 10);
        params.melody_density = Math.max(20, params.melody_density - 10);
    }

    // Silence → strip down
    if (performance.silence_ratio > 0.5) {
        params.drum_density = Math.max(20, params.drum_density - 20);
        params.bass_density = Math.max(20, params.bass_density - 20);
        params.track_mute = [false, false, true, true]; // Keep drums + bass
    }

    // Wide pitch range → increase complexity
    if (performance.pitch_range_semitones > 12) {
        params.melody_complexity = Math.min(127, params.melody_complexity + 15);
    }

    return {
        musical_intent: "Auto-following performer energy",
        params,
        transition: "gradual_2bars"
    };
}
```

---

## 8. Build and Run

### 8.1 Prerequisites

- **C compiler** — GCC or Clang
- **Emscripten** — for WASM compilation ([install guide](https://emscripten.org/docs/getting_started))
- **Node.js** — for the Vite dev server

### 8.2 Engine — Native Build

```bash
cd engine
make                    # Builds library and test binaries
make test               # Runs all tests
./test/test_integration # Dumps MIDI events to stdout
```

### 8.3 Engine — WASM Build

```bash
cd engine
source ~/emsdk/emsdk_env.sh

emcc src/*.c \
    -I include \
    -O2 \
    -s EXPORTED_FUNCTIONS="[ \
        '_genseq_init', '_genseq_tick', '_genseq_start', '_genseq_stop', \
        '_genseq_feed_note', '_genseq_set_bpm', '_genseq_set_scale', \
        '_genseq_set_swing', '_genseq_regenerate', '_genseq_set_seed', \
        '_genseq_drum_params', '_genseq_bass_params', \
        '_genseq_melody_params', '_genseq_harmony_params', \
        '_malloc', '_free' \
    ]" \
    -s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8']" \
    -s MODULARIZE=1 \
    -s EXPORT_NAME="createGenseqModule" \
    -s TOTAL_MEMORY=65536 \
    -o ../web/public/wasm/genseq.js
```

### 8.4 Web App — Dev Server

```bash
cd web
npm install
npm run dev
# Open http://localhost:5173 (Vite default)
# Note: Web MIDI requires HTTPS or localhost
```

---

## 9. File Map

```
conductr/
├── engine/                     # Pure C library (independent build)
│   ├── include/
│   │   └── genseq.h
│   ├── src/
│   │   ├── genseq.c
│   │   ├── gen_drums.c
│   │   ├── gen_bass.c
│   │   ├── gen_melody.c
│   │   ├── gen_harmony.c
│   │   ├── music_utils.c
│   │   └── rng.c
│   ├── test/
│   │   ├── test_euclidean.c
│   │   ├── test_scale.c
│   │   ├── test_generators.c
│   │   └── test_integration.c
│   └── Makefile
├── web/                        # Browser app (independent build)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── public/
│   │   └── wasm/
│   │       ├── genseq.wasm
│   │       └── genseq.js
│   ├── src/
│   │   ├── app.js
│   │   ├── engine-bridge.js
│   │   ├── midi-output.js
│   │   ├── midi-input.js
│   │   ├── performance-analyzer.js
│   │   ├── musical-director.js
│   │   ├── param-interpolator.js
│   │   ├── fallback-director.js
│   │   ├── input-pads.js
│   │   ├── input-voice.js
│   │   ├── clock-worker.js
│   │   └── ui.js
│   └── css/
│       └── style.css
├── docs/
│   ├── overview.md
│   └── initial_plan.md
├── README.md
└── LICENSE
```

---

## 10. Development Phases

### Phase 1: Core Engine

All C code, native build, unit tests.

**Files:** `genseq.h`, `genseq.c`, `gen_drums.c`, `gen_bass.c`, `gen_melody.c`, `gen_harmony.c`, `music_utils.c`, `rng.c`, `Makefile`, `test_euclidean.c`, `test_scale.c`, `test_generators.c`, `test_integration.c`

**Done when:** `make test` passes. Integration test outputs correct MIDI events for all four tracks.

### Phase 2: Browser Playback

WASM build, JavaScript bridge, Web MIDI output, minimal page.

**Files:** Emscripten build command, `engine-bridge.js`, `clock-worker.js`, `midi-output.js`, `index.html`, `package.json`, `vite.config.js`

**Done when:** Click play → hear four tracks in a connected DAW.

### Phase 3: Interactive Input

All input modes, performance analyzer, UI.

**Files:** `input-pads.js`, `midi-input.js`, `performance-analyzer.js`, `param-interpolator.js`, `ui.js`, `style.css`

**Done when:** Playing notes feeds the engine, pattern grid animates with playhead, parameters interpolate smoothly.

### Phase 4: AI Director

Opus integration, text commands, fallback director.

**Files:** `musical-director.js`, system prompt, `fallback-director.js`, text input UI, intent display

**Done when:** Type "make it funky" → arrangement changes. Fallback director works when API is unavailable.

### Phase 5: Voice Control & Polish

Speech API, UI polish, documentation.

**Files:** `input-voice.js`, error handling, `README.md`, `LICENSE`, API endpoint configuration

**Done when:** Speak commands hands-free, app handles all error states gracefully, a new contributor can clone the repo and run it.

---

## 11. Portability

The `engine/` directory is pure C with zero dependencies. The same code compiles for multiple targets:

| Target | Integration |
|---|---|
| **Browser** | WASM via Emscripten |
| **iOS** | Static `.a` library, Swift bridge via C interop |
| **macOS / Linux** | Direct C compilation, ALSA or CoreMIDI |
| **Microcontrollers** (STM32, RP2040, ESP32) | Cross-compile, UART MIDI or USB-MIDI via TinyUSB |
| **Raspberry Pi** | Native ARM compile + ALSA MIDI |

The Opus 4.6 Musical Director requires internet access. For offline or embedded targets, use the fallback rule-based director or a cached set of parameter presets.
