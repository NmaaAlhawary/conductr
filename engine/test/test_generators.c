#include "genseq.h"
#include <stdio.h>
#include <string.h>

static int tests_run = 0;
static int tests_passed = 0;

#define ASSERT(cond, msg) do { \
    tests_run++; \
    if (!(cond)) { \
        printf("FAIL: %s (line %d)\n", msg, __LINE__); \
        return 1; \
    } else { \
        tests_passed++; \
    } \
} while(0)

static int is_in_scale(uint8_t note, uint8_t root, uint16_t mask)
{
    uint8_t pc = ((note - root) % 12 + 12) % 12;
    return (mask & (1 << pc)) != 0;
}

static int test_drums(void)
{
    Genseq seq;
    uint8_t s;
    int has_notes = 0;

    genseq_init(&seq, 42);
    genseq_generate_drums(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        GenseqEvent *ev = &seq.next_patterns[GENSEQ_TRACK_DRUMS].events[s];
        if (ev->velocity > 0) {
            ASSERT(ev->velocity >= 1 && ev->velocity <= 127,
                   "drum velocity in range");
            ASSERT(ev->channel == 9, "drum channel is 9");
            has_notes = 1;
        }
    }
    ASSERT(has_notes, "drums generated at least one note");
    return 0;
}

static int test_drums_determinism(void)
{
    Genseq seq1, seq2;

    genseq_init(&seq1, 42);
    genseq_generate_drums(&seq1);

    genseq_init(&seq2, 42);
    genseq_generate_drums(&seq2);

    ASSERT(memcmp(seq1.next_patterns[GENSEQ_TRACK_DRUMS].events,
                  seq2.next_patterns[GENSEQ_TRACK_DRUMS].events,
                  sizeof(GenseqEvent) * MAX_STEPS) == 0,
           "drums deterministic with same seed");
    return 0;
}

static int test_bass(void)
{
    Genseq seq;
    uint8_t s;
    int has_notes = 0;

    genseq_init(&seq, 42);
    genseq_generate_bass(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        GenseqEvent *ev = &seq.next_patterns[GENSEQ_TRACK_BASS].events[s];
        if (ev->velocity > 0) {
            ASSERT(ev->velocity >= 1 && ev->velocity <= 127,
                   "bass velocity in range");
            ASSERT(ev->note >= 1 && ev->note <= 127,
                   "bass note in MIDI range");
            ASSERT(ev->channel == 0, "bass channel is 0");
            /* Check note is in scale */
            ASSERT(is_in_scale(ev->note, seq.context.root_note,
                               seq.context.scale_mask),
                   "bass note in scale");
            has_notes = 1;
        }
    }
    ASSERT(has_notes, "bass generated at least one note");
    return 0;
}

static int test_melody(void)
{
    Genseq seq;
    uint8_t s;
    int has_notes = 0;

    genseq_init(&seq, 42);
    genseq_generate_melody(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        GenseqEvent *ev = &seq.next_patterns[GENSEQ_TRACK_MELODY].events[s];
        if (ev->velocity > 0) {
            ASSERT(ev->velocity >= 1 && ev->velocity <= 127,
                   "melody velocity in range");
            ASSERT(ev->note >= 1 && ev->note <= 127,
                   "melody note in MIDI range");
            ASSERT(ev->channel == 1, "melody channel is 1");
            ASSERT(is_in_scale(ev->note, seq.context.root_note,
                               seq.context.scale_mask),
                   "melody note in scale");
            has_notes = 1;
        }
    }
    ASSERT(has_notes, "melody generated at least one note");
    return 0;
}

static int test_harmony(void)
{
    Genseq seq;
    uint8_t s;
    int has_notes = 0;

    genseq_init(&seq, 42);
    /* Harmony reads from melody, so generate melody first */
    genseq_generate_melody(&seq);
    genseq_generate_harmony(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        GenseqEvent *ev = &seq.next_patterns[GENSEQ_TRACK_HARMONY].events[s];
        if (ev->velocity > 0) {
            ASSERT(ev->velocity >= 1 && ev->velocity <= 127,
                   "harmony velocity in range");
            ASSERT(ev->note >= 1 && ev->note <= 127,
                   "harmony note in MIDI range");
            ASSERT(ev->channel == 2, "harmony channel is 2");
            ASSERT(is_in_scale(ev->note, seq.context.root_note,
                               seq.context.scale_mask),
                   "harmony note in scale");
            has_notes = 1;
        }
    }
    ASSERT(has_notes, "harmony generated at least one note");
    return 0;
}

static int test_melody_density_zero(void)
{
    Genseq seq;
    uint8_t s;
    int note_count = 0;

    genseq_init(&seq, 42);
    seq.melody_params.density = 0;
    genseq_generate_melody(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        if (seq.next_patterns[GENSEQ_TRACK_MELODY].events[s].velocity > 0)
            note_count++;
    }
    ASSERT(note_count == 0, "melody density=0 produces all rests");
    return 0;
}

static int test_melody_density_max(void)
{
    Genseq seq;
    uint8_t s;
    int note_count = 0;

    genseq_init(&seq, 42);
    seq.melody_params.density = 127;
    genseq_generate_melody(&seq);

    for (s = 0; s < seq.context.steps_per_bar; s++) {
        if (seq.next_patterns[GENSEQ_TRACK_MELODY].events[s].velocity > 0)
            note_count++;
    }
    ASSERT(note_count > 0, "melody density=127 produces notes");
    return 0;
}

int main(void)
{
    int fail = 0;

    printf("--- Generator Tests ---\n");
    fail |= test_drums();
    fail |= test_drums_determinism();
    fail |= test_bass();
    fail |= test_melody();
    fail |= test_harmony();
    fail |= test_melody_density_zero();
    fail |= test_melody_density_max();

    printf("Generators: %d/%d passed\n", tests_passed, tests_run);
    return fail ? 1 : 0;
}
