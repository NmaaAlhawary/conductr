#include "genseq.h"
#include <string.h>

void genseq_generate_harmony(Genseq *seq)
{
    GenseqPattern *mel = &seq->next_patterns[GENSEQ_TRACK_MELODY];
    GenseqPattern *pat = &seq->next_patterns[GENSEQ_TRACK_HARMONY];
    GenseqHarmonyParams *params = &seq->harmony_params;
    GenseqContext *ctx = &seq->context;
    uint8_t steps = ctx->steps_per_bar;
    uint8_t s;

    memset(pat->events, 0, sizeof(pat->events));
    pat->length = steps;
    pat->channel = 2;
    pat->octave_base = 4;

    for (s = 0; s < steps; s++) {
        int8_t mel_degree;
        int8_t harm_degree;
        int16_t harm_note;
        int16_t vel;

        /* If melody rests, harmony rests */
        if (mel->events[s].velocity == 0) {
            pat->events[s].step = s;
            pat->events[s].channel = 2;
            continue;
        }

        /* If thin_rhythm and weak beat, rest */
        if (params->thin_rhythm) {
            uint8_t beat_len = steps / 4;
            if (beat_len > 0 && (s % beat_len) != 0) {
                pat->events[s].step = s;
                pat->events[s].channel = 2;
                continue;
            }
        }

        /* Get melody degree */
        mel_degree = genseq_midi_to_scale_degree(mel->events[s].note,
                                                  ctx->root_note,
                                                  ctx->scale_mask);

        /* Apply interval offset */
        if (params->mode == GENSEQ_HARMONY_BELOW) {
            harm_degree = mel_degree - (int8_t)params->interval;
        } else {
            harm_degree = mel_degree + (int8_t)params->interval;
        }

        harm_note = genseq_scale_degree_to_midi(ctx->root_note,
                                                 ctx->scale_mask,
                                                 harm_degree,
                                                 pat->octave_base);

        /* Velocity = melody velocity - 10 */
        vel = (int16_t)mel->events[s].velocity - 10;
        if (vel < 1) vel = 1;

        pat->events[s].note = (uint8_t)harm_note;
        pat->events[s].velocity = (uint8_t)vel;
        pat->events[s].channel = 2;
        pat->events[s].step = s;
        pat->events[s].duration = 1;
        pat->events[s].flags = 0;
    }
}
