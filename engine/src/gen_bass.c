#include "genseq.h"
#include <string.h>

/* 8 rhythm templates, 16 steps each.
   REST=0, NOTE=1, TIE=2, ACCENT=3 */
static const uint8_t bass_templates[8][16] = {
    /* 0: whole */
    {3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2},
    /* 1: half */
    {3, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 2},
    /* 2: quarter */
    {3, 2, 2, 2, 1, 2, 2, 2, 1, 2, 2, 2, 1, 2, 2, 2},
    /* 3: root_fifth (8-step, loops) */
    {3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 2},
    /* 4: eighth */
    {1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1},
    /* 5: syncopated_1 */
    {3, 0, 0, 1, 0, 0, 3, 0, 0, 1, 0, 0, 3, 0, 0, 0},
    /* 6: syncopated_2 */
    {3, 0, 1, 0, 0, 1, 0, 0, 3, 0, 1, 0, 0, 1, 0, 0},
    /* 7: offbeat */
    {0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1},
};

void genseq_generate_bass(Genseq *seq)
{
    GenseqPattern *pat = &seq->next_patterns[GENSEQ_TRACK_BASS];
    GenseqBassParams *params = &seq->bass_params;
    GenseqBassState *state = &seq->bass_state;
    GenseqContext *ctx = &seq->context;
    uint8_t steps = ctx->steps_per_bar;
    uint8_t tmpl_idx = params->rhythm_template;
    uint8_t s;

    memset(pat->events, 0, sizeof(pat->events));
    pat->length = steps;
    pat->channel = 0;
    pat->octave_base = 2;

    if (tmpl_idx > 7) tmpl_idx = 0;

    for (s = 0; s < steps; s++) {
        uint8_t slot = bass_templates[tmpl_idx][s % 16];
        int8_t degree;
        int16_t midi_note;
        uint8_t vel;

        if (slot == GENSEQ_BASS_REST) {
            pat->events[s].note = 0;
            pat->events[s].velocity = 0;
            pat->events[s].channel = 0;
            pat->events[s].step = s;
            continue;
        }

        if (slot == GENSEQ_BASS_TIE) {
            /* Copy previous note as a tie */
            if (s > 0 && pat->events[s - 1].velocity > 0) {
                pat->events[s].note = pat->events[s - 1].note;
                pat->events[s].velocity = pat->events[s - 1].velocity;
                pat->events[s].channel = 0;
                pat->events[s].step = s;
                pat->events[s].flags = GENSEQ_FLAG_TIE;
            }
            continue;
        }

        /* NOTE or ACCENT: select pitch */
        {
            uint8_t beat_len = steps / 4;
            uint8_t is_strong = (beat_len > 0 && (s % beat_len) == 0) ? 1 : 0;

            if (is_strong) {
                /* Weighted random: root 60%, fifth 30%, third 10% */
                uint32_t r = genseq_rng(&seq->rng_seed) % 100;
                if (r < 60) {
                    degree = 0;       /* Root */
                } else if (r < 90) {
                    degree = 4;       /* Fifth */
                } else {
                    degree = 2;       /* Third */
                }
            } else {
                if (params->movement < 40) {
                    /* Pedal on root */
                    degree = 0;
                } else if (params->movement < 100) {
                    /* Step toward root */
                    if (state->current_degree > 0)
                        degree = state->current_degree - 1;
                    else if (state->current_degree < 0)
                        degree = state->current_degree + 1;
                    else
                        degree = 0;
                } else {
                    /* Walking: stepwise ±1 */
                    uint32_t r = genseq_rng(&seq->rng_seed);
                    degree = state->current_degree + ((r & 1) ? 1 : -1);
                    if (degree < -4) degree = -4;
                    if (degree > 6) degree = 6;
                }
            }

            state->current_degree = degree;

            midi_note = genseq_scale_degree_to_midi(ctx->root_note,
                                                     ctx->scale_mask,
                                                     degree, pat->octave_base);

            vel = (slot == GENSEQ_BASS_ACCENT) ? 110 : 85;

            /* Apply density: random chance to rest */
            if (params->density < 127) {
                uint32_t r = genseq_rng(&seq->rng_seed) % 128;
                if (r > params->density) {
                    pat->events[s].note = 0;
                    pat->events[s].velocity = 0;
                    pat->events[s].channel = 0;
                    pat->events[s].step = s;
                    continue;
                }
            }

            pat->events[s].note = (uint8_t)midi_note;
            pat->events[s].velocity = vel;
            pat->events[s].channel = 0;
            pat->events[s].step = s;
            pat->events[s].duration = 1;
            pat->events[s].flags = (slot == GENSEQ_BASS_ACCENT)
                                   ? GENSEQ_FLAG_ACCENT : 0;
            state->prev_note = (uint8_t)midi_note;
        }
    }
}
