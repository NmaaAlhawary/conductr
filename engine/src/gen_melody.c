#include "genseq.h"
#include <string.h>

void genseq_generate_melody(Genseq *seq)
{
    GenseqPattern *pat = &seq->next_patterns[GENSEQ_TRACK_MELODY];
    GenseqMelodyParams *params = &seq->melody_params;
    GenseqMelodyState *state = &seq->melody_state;
    GenseqContext *ctx = &seq->context;
    uint8_t steps = ctx->steps_per_bar;
    uint8_t s;

    memset(pat->events, 0, sizeof(pat->events));
    pat->length = steps;
    pat->channel = 1;
    pat->octave_base = 4;

    for (s = 0; s < steps; s++) {
        uint32_t r;
        int8_t interval;
        int8_t new_degree;
        int16_t midi_note;
        uint8_t phrase_len = params->phrase_length;

        if (phrase_len == 0) phrase_len = 8;

        /* 1. Rest decision */
        r = genseq_rng(&seq->rng_seed) % 128;
        if (r > params->density) {
            pat->events[s].note = 0;
            pat->events[s].velocity = 0;
            pat->events[s].channel = 1;
            pat->events[s].step = s;
            continue;
        }

        /* 2. Phrase boundary: snap to nearest chord tone */
        if (s % phrase_len == phrase_len - 1 && ctx->num_chord_tones > 0) {
            new_degree = genseq_nearest_chord_tone(state->current_degree,
                                                    ctx->chord_tones,
                                                    ctx->num_chord_tones);
            state->prev_interval = new_degree - state->current_degree;
            state->current_degree = new_degree;
            state->steps_in_direction = 0;

            midi_note = genseq_scale_degree_to_midi(ctx->root_note,
                                                     ctx->scale_mask,
                                                     new_degree,
                                                     pat->octave_base);
            pat->events[s].note = (uint8_t)midi_note;
            pat->events[s].velocity = 90;
            pat->events[s].channel = 1;
            pat->events[s].step = s;
            pat->events[s].duration = 1;
            continue;
        }

        /* 3. Direction management */
        r = genseq_rng(&seq->rng_seed) % 100;
        if (state->steps_in_direction >= 3) {
            if (r < 80) state->direction = -state->direction;
        } else if (state->steps_in_direction >= 2) {
            if (r < 50) state->direction = -state->direction;
        } else {
            if (r < 20) state->direction = -state->direction;
        }

        /* 4. Interval selection (gap-fill principle) */
        if (state->prev_interval >= 3 || state->prev_interval <= -3) {
            /* Large previous interval: step back 70% */
            r = genseq_rng(&seq->rng_seed) % 100;
            if (r < 70) {
                interval = 1;
            } else {
                interval = 2;
            }
        } else {
            /* Weighted: 1=50%, 2=25%, 3=15%, 4+=10% scaled by complexity */
            r = genseq_rng(&seq->rng_seed) % 100;
            if (r < 50) {
                interval = 1;
            } else if (r < 75) {
                interval = 2;
            } else if (r < 90) {
                interval = 3;
            } else {
                /* Scale by complexity: higher complexity -> bigger jumps */
                interval = 2 + (int8_t)(params->complexity / 42);
                if (interval > 5) interval = 5;
            }
        }

        /* 5. Apply direction, bounce off range boundaries */
        new_degree = state->current_degree + interval * state->direction;

        if (new_degree > (int8_t)params->range_high) {
            state->direction = -1;
            new_degree = state->current_degree - interval;
        }
        if (new_degree < (int8_t)params->range_low) {
            state->direction = 1;
            new_degree = state->current_degree + interval;
        }

        /* Final clamp */
        if (new_degree > (int8_t)params->range_high)
            new_degree = (int8_t)params->range_high;
        if (new_degree < (int8_t)params->range_low)
            new_degree = (int8_t)params->range_low;

        /* 6. Chord-tone gravity on strong beats */
        {
            uint8_t beat_len = steps / 4;
            if (beat_len > 0 && (s % beat_len) == 0 &&
                ctx->num_chord_tones > 0) {
                int8_t nearest = genseq_nearest_chord_tone(new_degree,
                                                            ctx->chord_tones,
                                                            ctx->num_chord_tones);
                int8_t dist = nearest - new_degree;
                if (dist < 0) dist = -dist;
                if (dist <= 1)
                    new_degree = nearest;
            }
        }

        /* Update state */
        state->prev_interval = new_degree - state->current_degree;
        if (new_degree > state->current_degree) {
            if (state->direction == 1)
                state->steps_in_direction++;
            else {
                state->direction = 1;
                state->steps_in_direction = 1;
            }
        } else if (new_degree < state->current_degree) {
            if (state->direction == -1)
                state->steps_in_direction++;
            else {
                state->direction = -1;
                state->steps_in_direction = 1;
            }
        } else {
            state->steps_in_direction = 0;
        }

        state->current_degree = new_degree;

        /* 7. Convert to MIDI note */
        midi_note = genseq_scale_degree_to_midi(ctx->root_note,
                                                 ctx->scale_mask,
                                                 new_degree,
                                                 pat->octave_base);

        /* Velocity with some variation */
        {
            uint8_t base_vel = 80;
            int16_t vel = (int16_t)base_vel;
            uint32_t rv = genseq_rng(&seq->rng_seed);
            vel += (int16_t)(rv % 21) - 10;   /* ±10 */
            if (vel < 1) vel = 1;
            if (vel > 127) vel = 127;

            pat->events[s].note = (uint8_t)midi_note;
            pat->events[s].velocity = (uint8_t)vel;
            pat->events[s].channel = 1;
            pat->events[s].step = s;
            pat->events[s].duration = 1;
            pat->events[s].flags = 0;
        }
    }
}
