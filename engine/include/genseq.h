#ifndef GENSEQ_H
#define GENSEQ_H

#include <stdint.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define GENSEQ_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define GENSEQ_EXPORT
#endif

/* Constants */
#define MAX_STEPS        64
#define MAX_CHORD_TONES  4
#define PPQN             24
#define MAX_DRUM_LAYERS  4
#define GENSEQ_NUM_TRACKS 4

/* Track indices */
#define GENSEQ_TRACK_DRUMS   0
#define GENSEQ_TRACK_BASS    1
#define GENSEQ_TRACK_MELODY  2
#define GENSEQ_TRACK_HARMONY 3

/* Event flags */
#define GENSEQ_FLAG_ACCENT  0x01
#define GENSEQ_FLAG_TIE     0x02
#define GENSEQ_FLAG_SLIDE   0x04

/* Bass rhythm encoding */
#define GENSEQ_BASS_REST    0
#define GENSEQ_BASS_NOTE    1
#define GENSEQ_BASS_TIE     2
#define GENSEQ_BASS_ACCENT  3

/* Harmony modes */
#define GENSEQ_HARMONY_ABOVE  0
#define GENSEQ_HARMONY_BELOW  1

/* Common scale masks */
#define GENSEQ_SCALE_MAJOR       0xAB5
#define GENSEQ_SCALE_MINOR       0x5AD
#define GENSEQ_SCALE_DORIAN      0x5B5
#define GENSEQ_SCALE_MIXOLYDIAN  0x56B
#define GENSEQ_SCALE_PENTATONIC  0x295
#define GENSEQ_SCALE_BLUES       0x69D

/* --- Structs --- */

typedef struct {
    uint8_t  root_note;
    uint16_t scale_mask;
    uint8_t  chord_tones[MAX_CHORD_TONES];
    uint8_t  num_chord_tones;
    uint16_t bpm;
    uint8_t  step;
    uint8_t  steps_per_bar;
    uint8_t  swing_amount;
    uint16_t bar_count;
} GenseqContext;

typedef struct {
    uint8_t note;
    uint8_t velocity;
    uint8_t channel;
    uint8_t step;
    uint8_t duration;
    uint8_t flags;
} GenseqEvent;

typedef struct {
    GenseqEvent events[MAX_STEPS];
    uint8_t     length;
    uint8_t     channel;
    uint8_t     octave_base;
    uint8_t     note_range;
} GenseqPattern;

typedef struct {
    uint8_t note;
    uint8_t hits;
    uint8_t steps;
    uint8_t rotation;
    uint8_t velocity_base;
    uint8_t accent_mask;
} GenseqDrumLayer;

typedef struct {
    GenseqDrumLayer layers[MAX_DRUM_LAYERS];
    uint8_t         num_layers;
    uint8_t         density;
} GenseqDrumParams;

typedef struct {
    uint8_t rhythm_template;
    uint8_t movement;
    uint8_t density;
    uint8_t degree_weights[7];
} GenseqBassParams;

typedef struct {
    uint8_t density;
    uint8_t complexity;
    uint8_t range_low;
    uint8_t range_high;
    uint8_t phrase_length;
} GenseqMelodyParams;

typedef struct {
    uint8_t interval;
    uint8_t mode;
    uint8_t thin_rhythm;
} GenseqHarmonyParams;

typedef struct {
    int8_t  direction;
    uint8_t steps_in_direction;
    int8_t  current_degree;
    int8_t  prev_interval;
} GenseqMelodyState;

typedef struct {
    int8_t  current_degree;
    uint8_t prev_note;
} GenseqBassState;

typedef struct {
    GenseqContext       context;

    GenseqPattern       patterns[GENSEQ_NUM_TRACKS];
    GenseqPattern       next_patterns[GENSEQ_NUM_TRACKS];
    uint8_t             pattern_ready[GENSEQ_NUM_TRACKS];

    GenseqDrumParams    drum_params;
    GenseqBassParams    bass_params;
    GenseqMelodyParams  melody_params;
    GenseqHarmonyParams harmony_params;

    GenseqMelodyState   melody_state;
    GenseqBassState     bass_state;

    uint32_t            rng_seed;

    GenseqEvent         output_buffer[GENSEQ_NUM_TRACKS * 2];
    uint8_t             output_count;

    uint8_t             regenerate_flags;
    uint8_t             lock_flags;
    uint8_t             running;
} Genseq;

/* --- Internal API (no GENSEQ_EXPORT) --- */

uint32_t genseq_rng(uint32_t *seed);

int16_t  genseq_scale_degree_to_midi(uint8_t root, uint16_t scale_mask,
                                     int8_t degree, uint8_t octave);
int8_t   genseq_midi_to_scale_degree(uint8_t note, uint8_t root,
                                     uint16_t scale_mask);
uint8_t  genseq_nearest_in_scale(uint8_t note, uint8_t root,
                                 uint16_t scale_mask);
int8_t   genseq_nearest_chord_tone(int8_t degree,
                                   const uint8_t *chord_tones,
                                   uint8_t count);

uint8_t  genseq_popcount12(uint16_t mask);
uint8_t  genseq_nth_set_bit(uint16_t mask, uint8_t n);

void     genseq_euclidean(uint8_t hits, uint8_t steps, uint8_t *output);

void     genseq_generate_drums(Genseq *seq);
void     genseq_generate_bass(Genseq *seq);
void     genseq_generate_melody(Genseq *seq);
void     genseq_generate_harmony(Genseq *seq);

/* --- Public API (GENSEQ_EXPORT) --- */

GENSEQ_EXPORT void    genseq_init(Genseq *seq, uint32_t seed);
GENSEQ_EXPORT void    genseq_reset(Genseq *seq);

GENSEQ_EXPORT void    genseq_set_bpm(Genseq *seq, uint16_t bpm);
GENSEQ_EXPORT void    genseq_set_time_signature(Genseq *seq,
                                                 uint8_t steps_per_bar);
GENSEQ_EXPORT void    genseq_set_swing(Genseq *seq, uint8_t amount);
GENSEQ_EXPORT void    genseq_set_scale(Genseq *seq, uint8_t root,
                                        uint16_t scale_mask);
GENSEQ_EXPORT void    genseq_set_chord(Genseq *seq,
                                        const uint8_t *chord_tones,
                                        uint8_t count);

GENSEQ_EXPORT void    genseq_feed_note(Genseq *seq, uint8_t note,
                                        uint8_t velocity);
GENSEQ_EXPORT void    genseq_feed_chord(Genseq *seq, const uint8_t *notes,
                                         uint8_t count);

GENSEQ_EXPORT void    genseq_start(Genseq *seq);
GENSEQ_EXPORT void    genseq_stop(Genseq *seq);
GENSEQ_EXPORT void    genseq_continue(Genseq *seq);
GENSEQ_EXPORT void    genseq_set_position(Genseq *seq, uint8_t step, uint16_t bar);

GENSEQ_EXPORT uint8_t genseq_tick(Genseq *seq);

GENSEQ_EXPORT const GenseqEvent *genseq_get_events(Genseq *seq,
                                                     uint8_t *count);
GENSEQ_EXPORT const GenseqEvent *genseq_get_track_event(Genseq *seq,
                                                          uint8_t track,
                                                          uint8_t step);

GENSEQ_EXPORT GenseqDrumParams    *genseq_drum_params(Genseq *seq);
GENSEQ_EXPORT GenseqBassParams    *genseq_bass_params(Genseq *seq);
GENSEQ_EXPORT GenseqMelodyParams  *genseq_melody_params(Genseq *seq);
GENSEQ_EXPORT GenseqHarmonyParams *genseq_harmony_params(Genseq *seq);

GENSEQ_EXPORT void    genseq_regenerate(Genseq *seq, uint8_t track_mask);
GENSEQ_EXPORT void    genseq_lock_pattern(Genseq *seq, uint8_t track_mask);
GENSEQ_EXPORT void    genseq_unlock_pattern(Genseq *seq, uint8_t track_mask);
GENSEQ_EXPORT void    genseq_set_seed(Genseq *seq, uint32_t seed);

GENSEQ_EXPORT uint32_t genseq_sizeof(void);
GENSEQ_EXPORT uint8_t  genseq_get_step(Genseq *seq);
GENSEQ_EXPORT uint16_t genseq_get_bar_count(Genseq *seq);

#endif /* GENSEQ_H */
