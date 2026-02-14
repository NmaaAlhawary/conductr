/**
 * Viz constants — track colors, mood presets, tuning values.
 */

// Track colors (hex integers for Three.js)
export const TRACK_COLORS = {
  drums:   0xe94560,
  bass:    0x0f3460,
  melody:  0x533483,
  harmony: 0x1a5276,
};

export const TRACK_COLOR_ARRAY = [
  TRACK_COLORS.drums,
  TRACK_COLORS.bass,
  TRACK_COLORS.melody,
  TRACK_COLORS.harmony,
];

export const PLAYER_COLOR = 0x00ffff;

// MIDI channel → track index mapping
export const CHANNEL_TO_TRACK = { 9: 0, 0: 1, 1: 2, 2: 3 };

// Mood presets: camera position, FOV, fog, ambient light, bloom
export const MOOD_PRESETS = {
  default: {
    cameraPos: [0, 12, 28],
    cameraLookAt: [0, 2, 0],
    fov: 65,
    fogColor: 0x0a0a18,
    fogDensity: 0.018,
    ambientColor: 0x1a1a3e,
    ambientIntensity: 0.4,
    bloomStrength: 0.6,
  },
  intimate: {
    cameraPos: [3, 6, 14],
    cameraLookAt: [0, 2, -2],
    fov: 50,
    fogColor: 0x12081e,
    fogDensity: 0.025,
    ambientColor: 0x2a1a3e,
    ambientIntensity: 0.35,
    bloomStrength: 0.5,
  },
  epic: {
    cameraPos: [0, 22, 35],
    cameraLookAt: [0, 0, -5],
    fov: 75,
    fogColor: 0x08081a,
    fogDensity: 0.012,
    ambientColor: 0x1a1a4e,
    ambientIntensity: 0.5,
    bloomStrength: 1.0,
  },
  tension: {
    cameraPos: [-6, 8, 16],
    cameraLookAt: [2, 3, -4],
    fov: 55,
    fogColor: 0x140a0a,
    fogDensity: 0.022,
    ambientColor: 0x3e1a1a,
    ambientIntensity: 0.3,
    bloomStrength: 0.7,
  },
  sparse: {
    cameraPos: [0, 20, 32],
    cameraLookAt: [0, 0, 0],
    fov: 70,
    fogColor: 0x0a0a20,
    fogDensity: 0.015,
    ambientColor: 0x161638,
    ambientIntensity: 0.25,
    bloomStrength: 0.3,
  },
  driving: {
    cameraPos: [2, 5, 12],
    cameraLookAt: [0, 3, -8],
    fov: 60,
    fogColor: 0x0a0818,
    fogDensity: 0.02,
    ambientColor: 0x1e1a3e,
    ambientIntensity: 0.45,
    bloomStrength: 0.8,
  },
};

// Mood keyword mapping
export const MOOD_KEYWORDS = {
  intimate: ['intimate', 'soft', 'gentle', 'quiet', 'tender', 'delicate', 'whisper'],
  epic:     ['epic', 'full', 'powerful', 'grand', 'big', 'massive', 'climax', 'intense'],
  tension:  ['tension', 'dark', 'suspense', 'ominous', 'anxious', 'dramatic', 'gritty'],
  sparse:   ['sparse', 'minimal', 'space', 'breath', 'rest', 'calm', 'stillness'],
  driving:  ['driving', 'funky', 'groove', 'push', 'energy', 'rhythm', 'pumping'],
};

// Pulse particle settings
export const PULSE = {
  enginePoolSize: 128,
  playerPoolSize: 16,
  lifetime: 2.5,       // seconds
  baseSize: 8.0,
  playerSizeMultiplier: 1.8,
  speed: 0.35,         // curve progress per second
};

// City generation
export const CITY = {
  groundSize: 80,
  gridSpacing: 4,
  buildingCount: 120,
  buildingSpread: 35,
  shortHeight: [1, 4],
  medHeight: [4, 10],
  tallHeight: [10, 22],
  windowStripCount: 200,
};

// Highway spline control points (4 highways weaving through the city)
export const HIGHWAY_PATHS = [
  // Drums — front left to back right
  [[-18,1,-10], [-8,1.5,-4], [0,2,0], [8,1.5,4], [18,1,10]],
  // Bass — front right to back left
  [[18,0.5,-10], [8,1,-4], [0,1.5,0], [-8,1,4], [-18,0.5,10]],
  // Melody — high arc through center
  [[-15,2,-8], [-5,4,-2], [0,5,2], [5,4,6], [15,2,10]],
  // Harmony — low weave
  [[-12,0.5,-12], [-4,1,-6], [4,1.5,0], [12,1,6], [20,0.5,12]],
];
