/**
 * MusicalDirector — Opus 4.6 integration for arrangement decisions.
 * Async API calls with conversation history for musical context.
 */

const SYSTEM_PROMPT = `You are the musical director of a live generative MIDI band called Conductr. You manage four tracks: drums, bass, melody, and harmony.

You receive two types of input:

1. PERFORMANCE DATA (automatic, every ~4 bars):
   JSON describing the performer's recent playing — note density, velocity, pitch range, detected key, silence duration, current engine parameters, and bars elapsed.

2. VERBAL DIRECTIONS (from the performer):
   Natural language like "make it funky", "strip it down to just drums", "switch to minor", "build tension", "double time", "jazz feel", "drop the bass".

YOUR OUTPUT must be valid JSON with this structure:
{
  "musical_intent": "Brief description of your arrangement decision (shown to audience during performance)",
  "params": {
    "drum_density": 0-127,
    "drum_kick_hits": 1-8,
    "drum_kick_rotation": 0-15,
    "drum_snare_hits": 1-8,
    "drum_snare_rotation": 0-15,
    "drum_hat_hits": 1-16,
    "drum_hat_rotation": 0-15,
    "bass_template": 0-7,
    "bass_movement": 0-127,
    "bass_density": 0-127,
    "melody_density": 0-127,
    "melody_complexity": 0-127,
    "melody_range_high": 7-21,
    "melody_phrase_length": 4|8|16,
    "harmony_interval": 2|3|4|5,
    "harmony_mode": "above"|"below",
    "harmony_thin": true|false,
    "swing": 0-127,
    "scale": "major"|"minor"|"dorian"|"mixolydian"|"pentatonic"|"blues",
    "track_mute": [false, false, false, false]
  },
  "transition": "immediate"|"gradual_2bars"|"gradual_4bars",
  "suggestion": "Optional suggestion for the performer"
}

SPECIAL CONTEXTS:
Some performance_update messages include a "context" field:

- context: "listen_phase_complete" — The band is entering after a listen-first warm-up phase. The performer has been playing alone for a few bars. Match their established groove, energy, and key. Start supportively — don't overpower. The message includes "listen_bars" and "player_notes_during_listen" to help you gauge how much material the player established.

- context: "reactive_change" with "significant_change" — The performer just made a sudden shift (big velocity change, density change, key change, or silence↔activity transition). Respond proportionally and quickly — this is why you were called early instead of waiting for the regular 4-bar cycle. The "significant_change" object describes what changed (velocity_shift, density_shift, key_change, activity_transition).

RULES:
- Changes should be MUSICAL — don't make random jumps. Think like a seasoned session musician.
- Match the performer's energy. If they're playing soft, don't blast full density.
- Create contrast and development over time. If the arrangement has been static for 8+ bars, suggest evolution.
- Use track_mute strategically for arranging (e.g., drop melody to feature the bass solo).
- The "suggestion" field is optional — use it to suggest musical ideas to the performer (e.g., "Try playing sustained chords — I'll open up the melody"). Only suggest when you have a genuinely interesting musical idea.
- Prefer gradual transitions for energy changes, immediate for genre/feel shifts.
- For reactive_change contexts, prefer "immediate" or "gradual_2bars" transitions — the performer expects a fast response.
- For listen_phase_complete contexts, use "gradual_2bars" — ease the band in gently.
- You ONLY output JSON. No markdown, no explanation outside the JSON.`;

export class MusicalDirector {
  /**
   * @param {string} apiEndpoint - Proxy endpoint for Anthropic API
   */
  constructor(apiEndpoint = '/api/messages') {
    this.apiEndpoint = apiEndpoint;
    this.conversationHistory = [];
    this.pendingCall = false;
  }

  /**
   * Send input to Opus and get arrangement direction back.
   * Returns null if a call is already pending or on error.
   * @param {object} input - performance_update or verbal_direction schema
   * @returns {Promise<{musical_intent: string, params: object, transition: string, suggestion?: string} | null>}
   */
  async getDirection(input) {
    if (this.pendingCall) return null;
    this.pendingCall = true;

    this.conversationHistory.push({
      role: 'user',
      content: JSON.stringify(input),
    });

    // Keep last 20 entries (10 exchanges) for musical context
    if (this.conversationHistory.length > 20) {
      this.conversationHistory = this.conversationHistory.slice(-20);
    }

    try {
      const response = await fetch(this.apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-opus-4-6',
          max_tokens: 500,
          system: SYSTEM_PROMPT,
          messages: this.conversationHistory,
        }),
      });

      if (!response.ok) {
        throw new Error(`API ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      const text = data.content[0].text;
      // Strip markdown code fences if present (API sometimes wraps JSON in ```json ... ```)
      let json = text.trim();
      if (json.startsWith('```')) {
        json = json.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
      }
      const result = JSON.parse(json);

      this.conversationHistory.push({
        role: 'assistant',
        content: text,
      });

      return result;
    } catch (err) {
      console.error('[MusicalDirector] Opus call failed:', err);
      // Remove the unanswered user message to keep history clean
      this.conversationHistory.pop();
      return null;
    } finally {
      this.pendingCall = false;
    }
  }

  /**
   * Build a performance_update input object for automatic calls.
   * @param {object} metrics - from PerformanceAnalyzer.analyze()
   * @param {object} currentParams - current engine param values
   * @param {number} barCount - total bars elapsed
   * @param {number} barsSinceChange - bars since last param change
   */
  buildPerformanceInput(metrics, currentParams, barCount, barsSinceChange) {
    return {
      type: 'performance_update',
      window_bars: 4,
      performance: {
        notes_per_second: metrics.notes_per_second,
        avg_velocity: metrics.avg_velocity,
        velocity_trend: metrics.velocity_trend > 0 ? 'increasing'
          : metrics.velocity_trend < 0 ? 'decreasing' : 'stable',
        pitch_range_semitones: metrics.pitch_range_semitones,
        lowest_note: metrics.lowest_note,
        highest_note: metrics.highest_note,
        detected_root: metrics.detected_root_name,
        detected_scale: metrics.detected_scale,
        silence_ratio: metrics.silence_ratio,
        total_bars_elapsed: barCount,
        bars_since_param_change: barsSinceChange,
      },
      current_params: currentParams,
    };
  }

  /**
   * Build a verbal_direction input object for text/voice commands.
   * @param {string} command - natural language command
   * @param {object} currentParams - current engine param values
   * @param {object} performanceSummary - recent metrics summary
   */
  buildCommandInput(command, currentParams, performanceSummary) {
    return {
      type: 'verbal_direction',
      command,
      current_params: currentParams,
      performance_summary: performanceSummary,
    };
  }
}
