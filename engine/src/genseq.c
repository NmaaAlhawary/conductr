#include "genseq.h"
#include <string.h>

GENSEQ_EXPORT void genseq_init(Genseq *seq, uint32_t seed)
{
    memset(seq, 0, sizeof(Genseq));

    /* Guard seed=0 (fixed point for xorshift) */
    if (seed == 0) seed = 0xDEADBEEF;
    seq->rng_seed = seed;

    /* Defaults: C major, 120 bpm, 16 steps */
    seq->context.root_note = 0;
    seq->context.scale_mask = GENSEQ_SCALE_MAJOR;
    seq->context.bpm = 120;
    seq->context.steps_per_bar = 16;

    /* Default chord tones: root, third, fifth */
    seq->context.chord_tones[0] = 0;
    seq->context.chord_tones[1] = 2;
    seq->context.chord_tones[2] = 4;
    seq->context.num_chord_tones = 3;

    /* Init melody state */
    seq->melody_state.direction = 1;
    seq->melody_state.current_degree = 7;

    /* Init bass state */
    seq->bass_state.current_degree = 0;

    /* Default melody params */
    seq->melody_params.density = 80;
    seq->melody_params.complexity = 50;
    seq->melody_params.range_low = 0;
    seq->melody_params.range_high = 14;
    seq->melody_params.phrase_length = 8;

    /* Default bass params */
    seq->bass_params.rhythm_template = 2;
    seq->bass_params.movement = 60;
    seq->bass_params.density = 127;

    /* Default drum params: kick + snare + hat */
    seq->drum_params.num_layers = 3;
    seq->drum_params.layers[0].note = 36;
    seq->drum_params.layers[0].hits = 4;
    seq->drum_params.layers[0].steps = 16;
    seq->drum_params.layers[0].rotation = 0;
    seq->drum_params.layers[0].velocity_base = 100;

    seq->drum_params.layers[1].note = 38;
    seq->drum_params.layers[1].hits = 4;
    seq->drum_params.layers[1].steps = 16;
    seq->drum_params.layers[1].rotation = 4;
    seq->drum_params.layers[1].velocity_base = 90;

    seq->drum_params.layers[2].note = 42;
    seq->drum_params.layers[2].hits = 7;
    seq->drum_params.layers[2].steps = 16;
    seq->drum_params.layers[2].rotation = 0;
    seq->drum_params.layers[2].velocity_base = 70;

    /* Default harmony params */
    seq->harmony_params.interval = 2;
    seq->harmony_params.mode = GENSEQ_HARMONY_ABOVE;
    seq->harmony_params.thin_rhythm = 0;

    /* Request generation for all tracks */
    seq->regenerate_flags = 0x0F;
}

GENSEQ_EXPORT void genseq_reset(Genseq *seq)
{
    uint32_t seed = seq->rng_seed;
    genseq_init(seq, seed);
}

GENSEQ_EXPORT void genseq_set_bpm(Genseq *seq, uint16_t bpm)
{
    seq->context.bpm = bpm;
}

GENSEQ_EXPORT void genseq_set_time_signature(Genseq *seq,
                                              uint8_t steps_per_bar)
{
    seq->context.steps_per_bar = steps_per_bar;
}

GENSEQ_EXPORT void genseq_set_swing(Genseq *seq, uint8_t amount)
{
    seq->context.swing_amount = amount;
}

GENSEQ_EXPORT void genseq_set_scale(Genseq *seq, uint8_t root,
                                     uint16_t scale_mask)
{
    seq->context.root_note = root;
    seq->context.scale_mask = scale_mask;
    /* Scale change triggers regeneration of all tracks */
    seq->regenerate_flags = 0x0F;
}

GENSEQ_EXPORT void genseq_set_chord(Genseq *seq, const uint8_t *chord_tones,
                                     uint8_t count)
{
    uint8_t i;
    if (count > MAX_CHORD_TONES) count = MAX_CHORD_TONES;
    for (i = 0; i < count; i++)
        seq->context.chord_tones[i] = chord_tones[i];
    seq->context.num_chord_tones = count;
}

GENSEQ_EXPORT void genseq_feed_note(Genseq *seq, uint8_t note,
                                     uint8_t velocity)
{
    (void)seq;
    (void)note;
    (void)velocity;
}

GENSEQ_EXPORT void genseq_feed_chord(Genseq *seq, const uint8_t *notes,
                                      uint8_t count)
{
    (void)seq;
    (void)notes;
    (void)count;
}

GENSEQ_EXPORT void genseq_start(Genseq *seq)
{
    seq->running = 1;
    /* Set step to steps_per_bar-1 so first tick wraps to step 0 */
    seq->context.step = seq->context.steps_per_bar - 1;
    seq->regenerate_flags = 0x0F;
}

GENSEQ_EXPORT void genseq_stop(Genseq *seq)
{
    seq->running = 0;
}

GENSEQ_EXPORT void genseq_continue(Genseq *seq)
{
    seq->running = 1;
}

GENSEQ_EXPORT void genseq_set_position(Genseq *seq, uint8_t step, uint16_t bar)
{
    /* Set step-1 so next tick processes the desired step */
    seq->context.step = (step == 0)
        ? seq->context.steps_per_bar - 1
        : step - 1;
    seq->context.bar_count = bar;
}

GENSEQ_EXPORT uint8_t genseq_tick(Genseq *seq)
{
    uint8_t i;
    GenseqContext *ctx = &seq->context;

    /* 1. Return 0 if not running */
    if (!seq->running)
        return 0;

    /* 2. Advance step */
    ctx->step = (ctx->step + 1) % ctx->steps_per_bar;
    if (ctx->step == 0)
        ctx->bar_count++;

    /* 3. Regeneration check: generate flagged + unlocked tracks */
    if (seq->regenerate_flags) {
        /* Order: drums → bass → melody → harmony */
        if ((seq->regenerate_flags & (1 << GENSEQ_TRACK_DRUMS)) &&
            !(seq->lock_flags & (1 << GENSEQ_TRACK_DRUMS))) {
            genseq_generate_drums(seq);
            seq->pattern_ready[GENSEQ_TRACK_DRUMS] = 1;
        }
        if ((seq->regenerate_flags & (1 << GENSEQ_TRACK_BASS)) &&
            !(seq->lock_flags & (1 << GENSEQ_TRACK_BASS))) {
            genseq_generate_bass(seq);
            seq->pattern_ready[GENSEQ_TRACK_BASS] = 1;
        }
        if ((seq->regenerate_flags & (1 << GENSEQ_TRACK_MELODY)) &&
            !(seq->lock_flags & (1 << GENSEQ_TRACK_MELODY))) {
            genseq_generate_melody(seq);
            seq->pattern_ready[GENSEQ_TRACK_MELODY] = 1;
        }
        if ((seq->regenerate_flags & (1 << GENSEQ_TRACK_HARMONY)) &&
            !(seq->lock_flags & (1 << GENSEQ_TRACK_HARMONY))) {
            genseq_generate_harmony(seq);
            seq->pattern_ready[GENSEQ_TRACK_HARMONY] = 1;
        }
        seq->regenerate_flags = 0;
    }

    /* 4. Pattern swap at bar boundary (step == 0) */
    if (ctx->step == 0) {
        for (i = 0; i < GENSEQ_NUM_TRACKS; i++) {
            if (seq->pattern_ready[i]) {
                GenseqPattern tmp = seq->patterns[i];
                seq->patterns[i] = seq->next_patterns[i];
                seq->next_patterns[i] = tmp;
                seq->pattern_ready[i] = 0;
            }
        }
    }

    /* 5. Collect output */
    seq->output_count = 0;
    for (i = 0; i < GENSEQ_NUM_TRACKS; i++) {
        GenseqEvent *ev = &seq->patterns[i].events[ctx->step];
        if (ev->velocity > 0) {
            seq->output_buffer[seq->output_count] = *ev;
            seq->output_buffer[seq->output_count].channel =
                seq->patterns[i].channel;
            seq->output_count++;
        }
    }

    /* 6. Return count */
    return seq->output_count;
}

GENSEQ_EXPORT const GenseqEvent *genseq_get_events(Genseq *seq,
                                                     uint8_t *count)
{
    if (count)
        *count = seq->output_count;
    return seq->output_buffer;
}

GENSEQ_EXPORT const GenseqEvent *genseq_get_track_event(Genseq *seq,
                                                          uint8_t track,
                                                          uint8_t step)
{
    if (track >= GENSEQ_NUM_TRACKS || step >= seq->patterns[track].length)
        return (const GenseqEvent *)0;
    return &seq->patterns[track].events[step];
}

GENSEQ_EXPORT GenseqDrumParams *genseq_drum_params(Genseq *seq)
{
    return &seq->drum_params;
}

GENSEQ_EXPORT GenseqBassParams *genseq_bass_params(Genseq *seq)
{
    return &seq->bass_params;
}

GENSEQ_EXPORT GenseqMelodyParams *genseq_melody_params(Genseq *seq)
{
    return &seq->melody_params;
}

GENSEQ_EXPORT GenseqHarmonyParams *genseq_harmony_params(Genseq *seq)
{
    return &seq->harmony_params;
}

GENSEQ_EXPORT void genseq_regenerate(Genseq *seq, uint8_t track_mask)
{
    seq->regenerate_flags |= track_mask;
}

GENSEQ_EXPORT void genseq_lock_pattern(Genseq *seq, uint8_t track_mask)
{
    seq->lock_flags |= track_mask;
}

GENSEQ_EXPORT void genseq_unlock_pattern(Genseq *seq, uint8_t track_mask)
{
    seq->lock_flags &= ~track_mask;
}

GENSEQ_EXPORT void genseq_set_seed(Genseq *seq, uint32_t seed)
{
    if (seed == 0) seed = 0xDEADBEEF;
    seq->rng_seed = seed;
}

GENSEQ_EXPORT uint32_t genseq_sizeof(void)
{
    return (uint32_t)sizeof(Genseq);
}

GENSEQ_EXPORT uint8_t genseq_get_step(Genseq *seq)
{
    return seq->context.step;
}

GENSEQ_EXPORT uint16_t genseq_get_bar_count(Genseq *seq)
{
    return seq->context.bar_count;
}
