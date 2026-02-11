#include "genseq.h"
#include <string.h>

void genseq_generate_drums(Genseq *seq)
{
    GenseqPattern *pat = &seq->next_patterns[GENSEQ_TRACK_DRUMS];
    GenseqDrumParams *params = &seq->drum_params;
    uint8_t steps = seq->context.steps_per_bar;
    uint8_t eucl_buf[MAX_STEPS];
    uint8_t s, l;

    memset(pat->events, 0, sizeof(pat->events));
    pat->length = steps;
    pat->channel = 9; /* MIDI channel 10 (0-indexed) */

    for (l = 0; l < params->num_layers && l < MAX_DRUM_LAYERS; l++) {
        GenseqDrumLayer *layer = &params->layers[l];
        uint8_t layer_steps = layer->steps;
        int16_t vel;

        if (layer_steps == 0 || layer->hits == 0)
            continue;

        genseq_euclidean(layer->hits, layer_steps, eucl_buf);

        for (s = 0; s < steps; s++) {
            uint8_t idx = (s + layer->rotation) % layer_steps;

            if (!eucl_buf[idx])
                continue;

            /* Start with base velocity */
            vel = (int16_t)layer->velocity_base;

            /* Metric accents (assuming 4 beats per bar = steps_per_bar/4) */
            {
                uint8_t beat_len = steps / 4;
                if (beat_len == 0) beat_len = 1;

                if (s == 0) {
                    vel += 20;              /* Beat 1 */
                } else if (beat_len > 0 && s == beat_len * 2) {
                    vel += 10;              /* Beat 3 */
                } else if (beat_len > 0 && (s % beat_len) == 0) {
                    vel -= 10;              /* Other downbeats (offbeats) */
                } else {
                    vel -= 20;              /* Subdivisions */
                }
            }

            /* Velocity jitter ±8 */
            {
                uint32_t r = genseq_rng(&seq->rng_seed);
                int16_t jitter = (int16_t)(r % 17) - 8;
                vel += jitter;
            }

            /* Clamp 1-127 */
            if (vel < 1) vel = 1;
            if (vel > 127) vel = 127;

            /* Highest velocity wins per step */
            if ((uint8_t)vel > pat->events[s].velocity) {
                pat->events[s].note = layer->note;
                pat->events[s].velocity = (uint8_t)vel;
                pat->events[s].channel = 9;
                pat->events[s].step = s;
                pat->events[s].duration = 1;
                pat->events[s].flags = 0;
            }
        }
    }
}
