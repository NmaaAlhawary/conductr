#include "genseq.h"
#include <stdio.h>

static int tests_run = 0;
static int tests_passed = 0;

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

static int test_popcount12(void)
{
    /* C major = 0xAB5 = 101010110101 = 7 notes */
    ASSERT_EQ(genseq_popcount12(0xAB5), 7, "popcount C major");
    /* C pentatonic = 0x295 = 001010010101 = 5 notes */
    ASSERT_EQ(genseq_popcount12(0x295), 5, "popcount pentatonic");
    ASSERT_EQ(genseq_popcount12(0x000), 0, "popcount empty");
    ASSERT_EQ(genseq_popcount12(0xFFF), 12, "popcount chromatic");
    return 0;
}

static int test_nth_set_bit(void)
{
    /* C major 0xAB5: bits set at 0,2,4,5,7,9,11 */
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 0), 0, "nth 0 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 1), 2, "nth 1 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 2), 4, "nth 2 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 3), 5, "nth 3 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 4), 7, "nth 4 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 5), 9, "nth 5 in major");
    ASSERT_EQ(genseq_nth_set_bit(0xAB5, 6), 11, "nth 6 in major");
    return 0;
}

static int test_scale_degree_to_midi(void)
{
    /* C major, degree 0, octave 4 → C4 = 48 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, 0, 4), 48,
              "degree 0 oct 4 = C4");
    /* degree 4 = fifth (G) → 48 + 7 = 55 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, 4, 4), 55,
              "degree 4 oct 4 = G4");
    /* degree 7 wraps to next octave: 7/7=1 oct, 7%7=0 → C5 = 60 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, 7, 4), 60,
              "degree 7 oct 4 = C5");
    /* degree -1 → B3 = 47 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, -1, 4), 47,
              "degree -1 oct 4 = B3");
    /* degree 2 = third (E) → 48 + 4 = 52 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, 2, 4), 52,
              "degree 2 oct 4 = E4");
    /* degree 1 = second (D) → 48 + 2 = 50 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, 1, 4), 50,
              "degree 1 oct 4 = D4");
    return 0;
}

static int test_negative_degrees(void)
{
    /* degree -2 → A3: oct_offset=-1, deg_within=5 → semitone=9, 0+9+3*12=45 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, -2, 4), 45,
              "degree -2 oct 4 = A3");
    /* degree -7 → C3 = 36 */
    ASSERT_EQ(genseq_scale_degree_to_midi(0, 0xAB5, -7, 4), 36,
              "degree -7 oct 4 = C3");
    return 0;
}

static int test_nearest_in_scale(void)
{
    /* C# (MIDI 49) is not in C major, nearest is C (48) or D (50) */
    {
        uint8_t result = genseq_nearest_in_scale(49, 0, 0xAB5);
        /* Should snap to nearest: +1→D or -1→C, both distance 1 */
        /* +1 is checked first in our impl */
        ASSERT_EQ(result == 50 || result == 48, 1,
                  "C# snaps to C or D");
    }
    /* F# (MIDI 54) not in C major, nearest is F (53) or G (55) */
    {
        uint8_t result = genseq_nearest_in_scale(54, 0, 0xAB5);
        ASSERT_EQ(result == 55 || result == 53, 1,
                  "F# snaps to F or G");
    }
    /* C (MIDI 48) is in C major, should return as-is */
    ASSERT_EQ(genseq_nearest_in_scale(48, 0, 0xAB5), 48,
              "C stays in scale");
    return 0;
}

static int test_round_trip(void)
{
    /* degree→midi→degree round trip.
       midi_to_scale_degree returns absolute degree from MIDI 0,
       so expected = deg + octave * notes_in_scale */
    int8_t deg;
    uint8_t notes = genseq_popcount12(0xAB5); /* 7 */
    for (deg = -7; deg <= 14; deg++) {
        int16_t midi = genseq_scale_degree_to_midi(0, 0xAB5, deg, 4);
        int8_t back = genseq_midi_to_scale_degree((uint8_t)midi, 0, 0xAB5);
        int8_t expected = (int8_t)(deg + 4 * (int8_t)notes);
        ASSERT_EQ(back, expected, "round trip degree");
    }
    return 0;
}

int main(void)
{
    int fail = 0;

    printf("--- Scale Tests ---\n");
    fail |= test_popcount12();
    fail |= test_nth_set_bit();
    fail |= test_scale_degree_to_midi();
    fail |= test_negative_degrees();
    fail |= test_nearest_in_scale();
    fail |= test_round_trip();

    printf("Scale: %d/%d passed\n", tests_passed, tests_run);
    return fail ? 1 : 0;
}
