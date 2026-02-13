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

#define ASSERT_EQ(actual, expected, msg) do { \
    tests_run++; \
    if ((actual) != (expected)) { \
        printf("FAIL: %s — got %d, expected %d (line %d)\n", \
               msg, (int)(actual), (int)(expected), __LINE__); \
        return 1; \
    } else { \
        tests_passed++; \
    } \
} while(0)

static int test_init_start_tick(void)
{
    Genseq seq;
    uint8_t total_events = 0;
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Tick 32 times (2 bars of 16 steps) */
    for (s = 0; s < 32; s++) {
        uint8_t count = genseq_tick(&seq);
        total_events += count;
    }

    ASSERT(total_events > 0, "2 bars produce events");
    ASSERT_EQ(seq.context.bar_count, 2, "bar count after 32 ticks");
    return 0;
}

static int test_events_have_valid_data(void)
{
    Genseq seq;
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    for (s = 0; s < 32; s++) {
        uint8_t count = genseq_tick(&seq);
        if (count > 0) {
            uint8_t n;
            const GenseqEvent *events = genseq_get_events(&seq, &n);
            uint8_t i;
            ASSERT_EQ(n, count, "get_events count matches tick return");
            for (i = 0; i < n; i++) {
                ASSERT(events[i].note > 0 && events[i].note <= 127,
                       "event note in range");
                ASSERT(events[i].velocity > 0 && events[i].velocity <= 127,
                       "event velocity in range");
            }
        }
    }
    return 0;
}

static int test_pattern_swap_at_bar(void)
{
    Genseq seq;
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Tick through first bar (16 steps) */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }
    ASSERT_EQ(seq.context.bar_count, 1, "bar count 1 after 16 ticks");

    /* At step 0 of bar 2, patterns should have been swapped in */
    /* Patterns should be populated after first bar boundary */
    {
        int has_pattern = 0;
        for (s = 0; s < 16; s++) {
            if (seq.patterns[GENSEQ_TRACK_DRUMS].events[s].velocity > 0) {
                has_pattern = 1;
                break;
            }
        }
        ASSERT(has_pattern, "drum pattern populated after swap");
    }
    return 0;
}

static int test_stop_returns_zero(void)
{
    Genseq seq;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Tick once to generate */
    genseq_tick(&seq);

    genseq_stop(&seq);
    ASSERT_EQ(genseq_tick(&seq), 0, "tick returns 0 when stopped");
    return 0;
}

static int test_start_after_stop(void)
{
    Genseq seq;
    uint8_t count;
    int s;
    uint8_t total = 0;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Run one bar */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }

    genseq_stop(&seq);
    count = genseq_tick(&seq);
    ASSERT_EQ(count, 0, "stopped returns 0");

    /* Restart */
    genseq_start(&seq);
    for (s = 0; s < 16; s++) {
        total += genseq_tick(&seq);
    }
    ASSERT(total > 0, "restarted produces events");
    return 0;
}

static int test_lock_prevents_regen(void)
{
    Genseq seq;
    GenseqEvent first_bar_drums[MAX_STEPS];
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Run one bar to get patterns */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }

    /* Save drum pattern */
    memcpy(first_bar_drums, seq.patterns[GENSEQ_TRACK_DRUMS].events,
           sizeof(first_bar_drums));

    /* Lock drums */
    genseq_lock_pattern(&seq, 1 << GENSEQ_TRACK_DRUMS);

    /* Force regeneration */
    genseq_regenerate(&seq, 0x0F);

    /* Run another bar */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }

    /* Drum pattern should be unchanged */
    ASSERT(memcmp(first_bar_drums, seq.patterns[GENSEQ_TRACK_DRUMS].events,
                  sizeof(first_bar_drums)) == 0,
           "locked drum pattern unchanged");
    return 0;
}

static int test_scale_change_triggers_regen(void)
{
    Genseq seq;
    GenseqEvent melody_before[MAX_STEPS];
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Run 2 bars to establish patterns */
    for (s = 0; s < 32; s++) {
        genseq_tick(&seq);
    }

    /* Save melody */
    memcpy(melody_before, seq.patterns[GENSEQ_TRACK_MELODY].events,
           sizeof(melody_before));

    /* Change scale to minor */
    genseq_set_scale(&seq, 0, GENSEQ_SCALE_MINOR);

    /* Run another bar — should regenerate */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }

    /* Melody should have changed (different scale, different seed state) */
    ASSERT(memcmp(melody_before, seq.patterns[GENSEQ_TRACK_MELODY].events,
                  sizeof(melody_before)) != 0,
           "melody changes after scale change");
    return 0;
}

static int test_determinism(void)
{
    Genseq seq1, seq2;
    int s;
    uint8_t events1[32], events2[32];

    genseq_init(&seq1, 42);
    genseq_start(&seq1);

    genseq_init(&seq2, 42);
    genseq_start(&seq2);

    for (s = 0; s < 32; s++) {
        events1[s] = genseq_tick(&seq1);
        events2[s] = genseq_tick(&seq2);
    }

    /* Both should produce identical event counts */
    ASSERT(memcmp(events1, events2, 32) == 0, "deterministic event counts");

    /* Both should have identical patterns */
    ASSERT(memcmp(seq1.patterns, seq2.patterns,
                  sizeof(GenseqPattern) * GENSEQ_NUM_TRACKS) == 0,
           "deterministic patterns");
    return 0;
}

static int test_get_track_event(void)
{
    Genseq seq;
    int s;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Run one bar */
    for (s = 0; s < 16; s++) {
        genseq_tick(&seq);
    }

    /* Track event accessor should work */
    {
        const GenseqEvent *ev = genseq_get_track_event(&seq, GENSEQ_TRACK_DRUMS, 0);
        ASSERT(ev != 0, "get_track_event returns non-null");
    }

    /* Out of bounds returns null */
    {
        const GenseqEvent *ev = genseq_get_track_event(&seq, GENSEQ_NUM_TRACKS, 0);
        ASSERT(ev == 0, "get_track_event OOB track returns null");
    }
    return 0;
}

static int test_continue_preserves_position(void)
{
    Genseq seq;
    int s;
    uint8_t step_before, bar_before;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Run 20 steps (into second bar) */
    for (s = 0; s < 20; s++) {
        genseq_tick(&seq);
    }

    step_before = seq.context.step;
    bar_before = seq.context.bar_count;

    genseq_stop(&seq);
    ASSERT_EQ(genseq_tick(&seq), 0, "stopped returns 0");

    /* Continue should resume without resetting position */
    genseq_continue(&seq);
    ASSERT_EQ(seq.running, 1, "continue sets running");

    genseq_tick(&seq);
    /* Step should advance from where it was, not reset to 0 */
    ASSERT_EQ(seq.context.step, (step_before + 1) % seq.context.steps_per_bar,
              "continue preserves step position");
    /* bar_count should be same or incremented by 1 if we wrapped */
    ASSERT(seq.context.bar_count >= bar_before,
           "continue preserves bar count");
    return 0;
}

static int test_set_position(void)
{
    Genseq seq;

    genseq_init(&seq, 42);
    genseq_start(&seq);

    /* Set position to step 8, bar 5 */
    genseq_set_position(&seq, 8, 5);
    ASSERT_EQ(seq.context.bar_count, 5, "set_position sets bar");

    /* Next tick should land on step 8 */
    genseq_tick(&seq);
    ASSERT_EQ(seq.context.step, 8, "set_position followed by tick lands on target step");

    /* Set position to step 0 — should wrap via steps_per_bar-1 */
    genseq_set_position(&seq, 0, 10);
    genseq_tick(&seq);
    ASSERT_EQ(seq.context.step, 0, "set_position step 0 works correctly");
    ASSERT_EQ(seq.context.bar_count, 11, "set_position step 0 increments bar on tick");
    return 0;
}

int main(void)
{
    int fail = 0;

    printf("--- Integration Tests ---\n");
    fail |= test_init_start_tick();
    fail |= test_events_have_valid_data();
    fail |= test_pattern_swap_at_bar();
    fail |= test_stop_returns_zero();
    fail |= test_start_after_stop();
    fail |= test_lock_prevents_regen();
    fail |= test_scale_change_triggers_regen();
    fail |= test_determinism();
    fail |= test_get_track_event();
    fail |= test_continue_preserves_position();
    fail |= test_set_position();

    printf("Integration: %d/%d passed\n", tests_passed, tests_run);
    return fail ? 1 : 0;
}
