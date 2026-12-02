// LUMEN FALL — tuning constants. One place for every number the game balances on,
// so the feel can be tuned without touching the simulation or the drawing.
export const CONFIG = {
  // Logical playfield. The canvas scales this 960x720 box to the window; screenshots
  // and the 300px contact sheet are judged against this layout.
  VIEW_W: 960,
  VIEW_H: 720,

  // The well: a vertical neon shaft the player falls through.
  WELL_X: 160,
  WELL_W: 640,
  WELL_RIGHT: 800,

  // Palette: dark field + at most three neon colours. White = the player / safe,
  // red = hazard, cyan = gems, walls and the shield. Nothing else glows.
  COLORS: {
    bg: '#04050a',
    bgDeep: '#070a14',
    grid: '#101a2e',
    wall: '#0e2a3a',
    wallEdge: '#22e6ff',
    player: '#ffffff',
    playerCore: '#bff6ff',
    gem: '#22e6ff',
    hazard: '#ff2d55',
    hazardDark: '#7a0e24',
    text: '#eaf6ff',
    dim: '#5d7d95',
    gold: '#ffd166',
  },

  // Player physics (units are logical pixels, time in seconds).
  PLAYER_R: 14,
  GRAVITY: 1500,
  FALL_MAX_BASE: 430,
  FALL_MAX_PER_WAVE: 55,
  FALL_MAX_CAP: 920,
  MOVE_ACCEL: 2800,
  MOVE_MAX: 390,
  MOVE_DAMP: 6.5,

  // PULSE: one verb that shoots down AND brakes the fall.
  PULSE_COOLDOWN: 0.38,
  PULSE_BRAKE: 0.22, // fall speed is multiplied by this on pulse
  PULSE_LIFT: 260, // extra upward kick on pulse
  PULSE_INPUT_BUFFER: 0.12, // a press just before cooldown ends still fires
  BOLT_SPEED: 1500,
  BOLT_W: 10,
  BOLT_H: 26,

  // Hull: gems ARE health. Start with 3, hold at most 5. Healing is slow on
  // purpose: one hull per GEM_HEAL_EVERY gems, so a passive fall cannot
  // out-heal the shaft — gems pay the score, not the damage.
  HULL_START: 3,
  HULL_MAX: 5,
  GEM_HEAL_EVERY: 3, // gems collected per +1 hull
  SHIELD_COST: 3, // hull paid for one shield that absorbs the next hit
  HIT_INVULN: 0.6, // seconds of mercy after taking a hit

  // DIVE RUSH: fall without pulsing and the rush arms — gems pay double
  // while it lasts. A pulse, or any hit, resets it. The risk is the reward:
  // the fastest way down is also the most exposed way down.
  RUSH_DELAY: 1.5, // seconds without a pulse before the rush arms
  RUSH_GEM_MULT: 2, // gems pay this many times their score while rushing

  // The opening: the first ledge comes ~1.2 s into the fall (620 px down
  // from the 140 px start), and the first TRAINING_LEDGES ledges thread a
  // gap near the centre, so a new player learns the gap before the shaft
  // starts dealing random ones. The gaps are safe for a centred fall
  // (jitter stays inside the gap's own margin), so the opening is a
  // tutorial, not a lottery — and the DIVE RUSH can be discovered there.
  // The threat is unchanged after that.
  FIRST_ROW_Y: 620,
  TRAINING_LEDGES: 8,

  // Scoring. Depth pays steadily; gems, kills and near-misses pay through the multiplier.
  METER_PX: 40, // 40 fallen pixels = 1 metre of depth
  WAVE_METERS: 100, // a new wave every 100 m
  GEM_SCORE: 50,
  KILL_SCORE: 100,
  GRAZE_SCORE: 25,
  GRAZE_DIST: 46, // passing a hazard within this gap (without touching) is a graze
  CHAIN_PER_MULT: 4, // every 4 chained scoring events raise the multiplier by 1
  MULT_MAX: 8,

  // Waves: each wave adds speed, density and a new hazard kind.
  DENSITY_BASE: 0.85,
  DENSITY_PER_WAVE: 0.12,
  LEDGE_GAP_MIN: 150,
  LEDGE_GAP_MAX: 230,
  // The ledge gap narrows as the waves climb, so threading it gets harder
  // even before the new hazard kinds arrive.
  LEDGE_GAP_MIN_PER_WAVE: 4,
  LEDGE_GAP_MAX_PER_WAVE: 8,
  LEDGE_GAP_MIN_FLOOR: 90,
  LEDGE_GAP_MAX_FLOOR: 110,
  MINE_R: 16,
  SPIKE_LEN: 26,
  SENTRY_FIRE_INTERVAL: 1.7,
  SENTRY_BOLT_SPEED: 340,
  RUBBLE_R: 20,

  // Feel: particles, shake and floating text budgets.
  PARTICLE_MAX: 220,
  SHAKE_MAX: 9,
  FLOAT_TEXT_MAX: 12,

  // Shots: the fixed seed every screenshot is staged from.
  SHOT_SEED: 7,
};
