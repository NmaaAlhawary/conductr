#include "genseq.h"

uint8_t genseq_popcount12(uint16_t mask)
{
    uint8_t count = 0;
    uint8_t i;
    for (i = 0; i < 12; i++) {
        if (mask & (1 << i))
            count++;
    }
    return count;
}

uint8_t genseq_nth_set_bit(uint16_t mask, uint8_t n)
{
    uint8_t count = 0;
    uint8_t i;
    for (i = 0; i < 12; i++) {
        if (mask & (1 << i)) {
            if (count == n)
                return i;
            count++;
        }
    }
    return 0;
}

int16_t genseq_scale_degree_to_midi(uint8_t root, uint16_t scale_mask,
                                    int8_t degree, uint8_t octave)
{
    int16_t notes_in_scale = (int16_t)genseq_popcount12(scale_mask);
    int16_t deg = (int16_t)degree;
    int16_t oct_offset;
    int16_t deg_within;
    int16_t semitone;
    int16_t result;

    if (notes_in_scale == 0)
        return (int16_t)root + (int16_t)octave * 12;

    /* Floor division for negative degrees */
    if (deg >= 0) {
        oct_offset = deg / notes_in_scale;
        deg_within = deg % notes_in_scale;
    } else {
        /* For negative: floor_div = (deg - (n-1)) / n for integer division */
        oct_offset = (deg - (notes_in_scale - 1)) / notes_in_scale;
        deg_within = deg - oct_offset * notes_in_scale;
    }

    semitone = (int16_t)genseq_nth_set_bit(scale_mask, (uint8_t)deg_within);
    result = (int16_t)root + semitone + ((int16_t)octave + oct_offset) * 12;

    /* Clamp to MIDI range */
    if (result < 0) result = 0;
    if (result > 127) result = 127;
    return result;
}

int8_t genseq_midi_to_scale_degree(uint8_t note, uint8_t root,
                                   uint16_t scale_mask)
{
    uint8_t notes_in_scale = genseq_popcount12(scale_mask);
    int16_t diff;
    int16_t octaves;
    int16_t pc;
    int8_t  deg_within = 0;
    uint8_t i;

    if (notes_in_scale == 0)
        return 0;

    diff = (int16_t)note - (int16_t)root;

    /* Compute octave offset and pitch class within octave */
    if (diff >= 0) {
        octaves = diff / 12;
        pc = diff % 12;
    } else {
        octaves = (diff - 11) / 12;
        pc = diff - octaves * 12;
    }

    /* Find which scale degree this pitch class corresponds to */
    for (i = 0; i < 12; i++) {
        if (i == (uint8_t)pc)
            break;
        if (scale_mask & (1 << i))
            deg_within++;
    }

    return (int8_t)(octaves * (int16_t)notes_in_scale + (int16_t)deg_within);
}

uint8_t genseq_nearest_in_scale(uint8_t note, uint8_t root,
                                uint16_t scale_mask)
{
    int16_t pc = ((int16_t)note - (int16_t)root) % 12;
    int8_t offset;

    if (pc < 0) pc += 12;

    if (scale_mask & (1 << pc))
        return note;

    for (offset = 1; offset <= 6; offset++) {
        int16_t up = (pc + offset) % 12;
        if (scale_mask & (1 << up)) {
            int16_t result = (int16_t)note + offset;
            return (uint8_t)(result > 127 ? 127 : result);
        }
        int16_t down = ((pc - offset) % 12 + 12) % 12;
        if (scale_mask & (1 << down)) {
            int16_t result = (int16_t)note - offset;
            return (uint8_t)(result < 0 ? 0 : result);
        }
    }

    return note;
}

int8_t genseq_nearest_chord_tone(int8_t degree, const uint8_t *chord_tones,
                                 uint8_t count)
{
    int8_t best = degree;
    int16_t best_dist = 127;
    uint8_t i;

    if (count == 0)
        return degree;

    for (i = 0; i < count; i++) {
        int16_t dist = (int16_t)degree - (int16_t)(int8_t)chord_tones[i];
        if (dist < 0) dist = -dist;
        if (dist < best_dist) {
            best_dist = dist;
            best = (int8_t)chord_tones[i];
        }
    }
    return best;
}

void genseq_euclidean(uint8_t hits, uint8_t steps, uint8_t *output)
{
    uint8_t bucket = 0;
    uint8_t i;

    for (i = 0; i < steps; i++) {
        bucket += hits;
        if (bucket >= steps) {
            bucket -= steps;
            output[i] = 1;
        } else {
            output[i] = 0;
        }
    }
}
