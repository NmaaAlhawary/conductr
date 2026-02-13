CC      ?= cc
CFLAGS  := -Wall -Wextra -std=c99 -Iinclude
AR      ?= ar

BUILD   := build
SRC     := src
TEST    := test

SRCS    := $(wildcard $(SRC)/*.c)
OBJS    := $(patsubst $(SRC)/%.c,$(BUILD)/%.o,$(SRCS))
LIB     := $(BUILD)/libgenseq.a

TESTS   := test_euclidean test_scale test_generators test_integration
TEST_BINS := $(patsubst %,$(BUILD)/%,$(TESTS))

.PHONY: all clean test

all: $(LIB) $(TEST_BINS)

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/%.o: $(SRC)/%.c | $(BUILD)
	$(CC) $(CFLAGS) -c $< -o $@

$(LIB): $(OBJS)
	$(AR) rcs $@ $^

$(BUILD)/test_%: $(TEST)/test_%.c $(LIB)
	$(CC) $(CFLAGS) $< -L$(BUILD) -lgenseq -o $@

test: $(TEST_BINS)
	@for t in $(TEST_BINS); do \
		echo "=== Running $$t ==="; \
		$$t || exit 1; \
	done
	@echo ""
	@echo "All tests passed."

clean:
	rm -rf $(BUILD)

# --- WASM build (requires Emscripten) ---
WASM_OUT := ../web/public/wasm

WASM_EXPORTS := '[\
	"_genseq_init","_genseq_reset",\
	"_genseq_set_bpm","_genseq_set_time_signature","_genseq_set_swing",\
	"_genseq_set_scale","_genseq_set_chord",\
	"_genseq_feed_note","_genseq_feed_chord",\
	"_genseq_start","_genseq_stop","_genseq_continue","_genseq_set_position",\
	"_genseq_tick",\
	"_genseq_get_events","_genseq_get_track_event",\
	"_genseq_drum_params","_genseq_bass_params",\
	"_genseq_melody_params","_genseq_harmony_params",\
	"_genseq_regenerate","_genseq_lock_pattern","_genseq_unlock_pattern",\
	"_genseq_set_seed",\
	"_genseq_sizeof","_genseq_get_step","_genseq_get_bar_count",\
	"_malloc","_free"\
]'

WASM_RUNTIME := '["ccall","cwrap","HEAPU8","getValue","setValue"]'

.PHONY: wasm

wasm:
	mkdir -p $(WASM_OUT)
	emcc $(SRCS) -Iinclude -O2 \
		-s EXPORTED_FUNCTIONS=$(WASM_EXPORTS) \
		-s EXPORTED_RUNTIME_METHODS=$(WASM_RUNTIME) \
		-s MODULARIZE=1 \
		-s EXPORT_NAME="createGenseqModule" \
		-s TOTAL_MEMORY=131072 \
		-o $(WASM_OUT)/genseq.js
