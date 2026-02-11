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

static int count_hits(const uint8_t *buf, uint8_t len)
{
    int c = 0;
    uint8_t i;
    for (i = 0; i < len; i++) {
        if (buf[i]) c++;
    }
    return c;
}

static int test_e3_8(void)
{
    uint8_t buf[8];
    /* E(3,8) Bresenham: bucket starts at 0, adds 3 each step
       Step 0: bucket=3 <8 -> 0
       Step 1: bucket=6 <8 -> 0
       Step 2: bucket=9 >=8, bucket=1 -> 1
       Step 3: bucket=4 <8 -> 0
       Step 4: bucket=7 <8 -> 0
       Step 5: bucket=10>=8, bucket=2 -> 1
       Step 6: bucket=5 <8 -> 0
       Step 7: bucket=8 >=8, bucket=0 -> 1
       Result: [0,0,1,0,0,1,0,1] */
    uint8_t expected[8] = {0, 0, 1, 0, 0, 1, 0, 1};
    genseq_euclidean(3, 8, buf);
    ASSERT(memcmp(buf, expected, 8) == 0, "E(3,8) pattern");
    ASSERT(count_hits(buf, 8) == 3, "E(3,8) hit count");
    return 0;
}

static int test_e4_16(void)
{
    uint8_t buf[16];
    genseq_euclidean(4, 16, buf);
    ASSERT(count_hits(buf, 16) == 4, "E(4,16) hit count");

    /* Verify even spacing: hits should be 4 steps apart */
    {
        int hits[4];
        int idx = 0;
        uint8_t i;
        for (i = 0; i < 16; i++) {
            if (buf[i]) hits[idx++] = i;
        }
        ASSERT(hits[1] - hits[0] == 4, "E(4,16) spacing 0-1");
        ASSERT(hits[2] - hits[1] == 4, "E(4,16) spacing 1-2");
        ASSERT(hits[3] - hits[2] == 4, "E(4,16) spacing 2-3");
    }
    return 0;
}

static int test_e5_8(void)
{
    uint8_t buf[8];
    genseq_euclidean(5, 8, buf);
    ASSERT(count_hits(buf, 8) == 5, "E(5,8) hit count");
    return 0;
}

static int test_e1_n(void)
{
    uint8_t buf[16];
    genseq_euclidean(1, 16, buf);
    ASSERT(count_hits(buf, 16) == 1, "E(1,16) hit count");
    return 0;
}

static int test_en_n(void)
{
    uint8_t buf[8];
    genseq_euclidean(8, 8, buf);
    ASSERT(count_hits(buf, 8) == 8, "E(8,8) all hits");
    {
        uint8_t i;
        for (i = 0; i < 8; i++) {
            ASSERT(buf[i] == 1, "E(8,8) every step is hit");
        }
    }
    return 0;
}

static int test_e0_n(void)
{
    uint8_t buf[8];
    memset(buf, 1, 8);
    genseq_euclidean(0, 8, buf);
    ASSERT(count_hits(buf, 8) == 0, "E(0,8) no hits");
    return 0;
}

int main(void)
{
    int fail = 0;

    printf("--- Euclidean Tests ---\n");
    fail |= test_e3_8();
    fail |= test_e4_16();
    fail |= test_e5_8();
    fail |= test_e1_n();
    fail |= test_en_n();
    fail |= test_e0_n();

    printf("Euclidean: %d/%d passed\n", tests_passed, tests_run);
    return fail ? 1 : 0;
}
