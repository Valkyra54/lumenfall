// LUMEN FALL — the simulation. One engine owns the fall: gravity, the pulse, hull,
// the chain multiplier, waves, hazards, near-misses and death. It knows nothing
// about the canvas; render.js draws whatever state this produces.
import { CONFIG } from './config.js';
import { circleHitsCircle, circleHitsRect, createWorld, cullAbove, ensureDepth } from './world.js';

const {
  VIEW_W, VIEW_H, WELL_X, WELL_W, WELL_RIGHT,
  PLAYER_R, GRAVITY, FALL_MAX_BASE, FALL_MAX_PER_WAVE, FALL_MAX_CAP,
  MOVE_ACCEL, MOVE_MAX, MOVE_DAMP,
  PULSE_COOLDOWN, PULSE_BRAKE, PULSE_LIFT,
  HULL_START, HULL_MAX, SHIELD_COST, HIT_INVULN, GEM_HEAL_EVERY,
  METER_PX, WAVE_METERS, GEM_SCORE, KILL_SCORE, GRAZE_SCORE, GRAZE_DIST,
  CHAIN_PER_MULT, MULT_MAX, MINE_R, SPIKE_LEN, SENTRY_FIRE_INTERVAL,
  SENTRY_BOLT_SPEED, RUBBLE_R, BOLT_SPEED, BOLT_W, BOLT_H,
  PARTICLE_MAX, SHAKE_MAX, FLOAT_TEXT_MAX,
  RUSH_DELAY, RUSH_GEM_MULT,
} = CONFIG;

export function createEngine(seed) {
  return {
    seed,
    state: 'title', // title | playing | dead
    time: 0,
    world: createWorld(seed),
    player: { x: (WELL_X + WELL_RIGHT) / 2, y: 140, vx: 0, vy: 0 },
    cameraY: 0,
    hull: HULL_START,
    shield: false,
    gemHeal: 0, // gems banked toward the next +1 hull (see GEM_HEAL_EVERY)
    rushActive: false, // DIVE RUSH: armed after RUSH_DELAY without a pulse
    rushTimer: 0, // seconds since the last pulse (or hit)
    shieldFlash: 0, // cyan ring burst while a shield absorb is visible, 0..1
    paused: false, // P / Esc freezes the fall; the same key resumes it
    scoreBonus: 0,
    gems: 0,
    kills: 0,
    grazes: 0,
    chain: 0,
    wave: 1,
    bolts: [], // the player's pulse bolts, falling faster than the player
    particles: [],
    texts: [],
    shake: 0,
    flash: 0, // red flash on damage, 0..1
    invuln: 0,
    cooldownEndsAt: 0,
    deathCause: '',
    banner: null, // { text, sub, t }
    hiScore: 0,
  };
}

export function depthMeters(e) {
  return Math.max(0, Math.floor(e.player.y / METER_PX));
}

export function score(e) {
  return depthMeters(e) + e.scoreBonus;
}

export function multiplier(e) {
  return Math.min(MULT_MAX, 1 + Math.floor(e.chain / CHAIN_PER_MULT));
}

export function waveOf(depthM) {
  return Math.floor(depthM / WAVE_METERS) + 1;
}

export function fallMax(wave) {
  return Math.min(FALL_MAX_CAP, FALL_MAX_BASE + (wave - 1) * FALL_MAX_PER_WAVE);
}

// Begin a fall from the title screen. The attract-mode shaft is thrown away and
// a fresh one is laid from the same seed, so every fall starts at the same door.
export function startFall(e) {
  e.world = createWorld(e.seed);
  e.cameraY = 0;
  e.player = { x: (WELL_X + WELL_RIGHT) / 2, y: 140, vx: 0, vy: 0 };
  e.rushActive = false;
  e.rushTimer = 0;
  e.state = 'playing';
  e.banner = { text: 'WAVE 1', sub: 'FALL. PULSE. SURVIVE.', t: 2.2 };
}

export function restart(e) {
  const seed = (e.seed + 1 + Math.floor(Math.random() * 1000)) >>> 0;
  const fresh = createEngine(seed);
  fresh.hiScore = e.hiScore;
  Object.assign(e, fresh);
  e.state = 'playing';
  e.banner = { text: 'WAVE 1', sub: 'FALL. PULSE. SURVIVE.', t: 2.2 };
}

// Buy a shield with hull: 3 hull for one absorbed hit. Only when it leaves
// at least 1 hull behind — the trade-off is the decision.
export function buyShield(e, sounds) {
  if (e.state !== 'playing' || e.shield) return false;
  if (e.hull <= SHIELD_COST) return false;
  e.hull -= SHIELD_COST;
  e.shield = true;
  sounds?.shieldBuy();
  addText(e, e.player.x, e.player.y - 34, 'SHIELD UP  −3', '#22e6ff', 22);
  burst(e, e.player.x, e.player.y, '#22e6ff', 14, 160);
  return true;
}

function addText(e, x, y, text, color, size = 18) {
  e.texts.push({ x, y, text, color, size, life: 1.1 });
  if (e.texts.length > FLOAT_TEXT_MAX) e.texts.shift();
}

function burst(e, x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.8);
    e.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 60,
      life: 0.5 + Math.random() * 0.4,
      max: 0.9,
      color,
      size: 2 + Math.random() * 3,
    });
  }
  if (e.particles.length > PARTICLE_MAX) {
    e.particles.splice(0, e.particles.length - PARTICLE_MAX);
  }
}

// One scoring event: pays score through the multiplier and lengthens the chain.
function award(e, base, x, y, label) {
  const mult = multiplier(e);
  e.scoreBonus += base * mult;
  e.chain += 1;
  if (label) addText(e, x, y, `${label} +${base * mult}`, '#eaf6ff', 18);
}

// The main step. input is the normalised Input; sounds is the SoundBank (may be null).
export function update(e, input, dt, sounds) {
  e.time += dt;
  input.tick(dt);

  if (e.state === 'title') {
    // Attract mode: the well drifts down behind the title, so the cover shows a
    // living shaft instead of a static backdrop.
    e.cameraY += 42 * dt;
    ensureDepth(e.world, e.cameraY + VIEW_H + 700, 1);
    cullAbove(e.world, e.cameraY);
    updateParticles(e, dt);
    if (input.pulsePressed || input.restartPressed) {
      input.consumePulse();
      input.consumeRestart();
      sounds?.unlock();
      startFall(e);
    }
    return;
  }

  if (e.state === 'dead') {
    updateParticles(e, dt);
    updateTexts(e, dt);
    e.shake = Math.max(0, e.shake - dt * 22);
    e.flash = Math.max(0, e.flash - dt * 1.4);
    if (input.restartPressed || input.pulsePressed) {
      input.consumeRestart();
      input.consumePulse();
      sounds?.unlock();
      restart(e);
    }
    return;
  }

  // Pause: P / Esc freezes the fall; the same key resumes it. Stale edges
  // are consumed on pausing so nothing fires on resume.
  if (input.pausePressed) {
    input.consumePause();
    e.paused = !e.paused;
    if (e.paused) {
      input.consumePulse();
      input.consumeShield();
      input.consumeMute();
      input.consumeRestart();
    }
  }
  if (e.paused) return;

  // ---- playing ----
  const p = e.player;

  // Steering, applied the same frame it is read.
  const steer = input.steer(p.x);
  p.vx += steer * MOVE_ACCEL * dt;
  p.vx *= Math.exp(-MOVE_DAMP * dt);
  p.vx = Math.max(-MOVE_MAX, Math.min(MOVE_MAX, p.vx));
  p.x += p.vx * dt;
  if (p.x < WELL_X + PLAYER_R) {
    p.x = WELL_X + PLAYER_R;
    p.vx = Math.abs(p.vx) * 0.3;
  }
  if (p.x > WELL_RIGHT - PLAYER_R) {
    p.x = WELL_RIGHT - PLAYER_R;
    p.vx = -Math.abs(p.vx) * 0.3;
  }

  // Gravity, capped by the wave's fall speed.
  p.vy = Math.min(fallMax(e.wave), p.vy + GRAVITY * dt);
  p.y += p.vy * dt;
  // The shaft's ceiling is the top of the screen: the player can never climb
  // out of view after a pulse.
  const ceiling = e.cameraY + 46;
  if (p.y < ceiling) {
    p.y = ceiling;
    p.vy = Math.max(0, p.vy);
  }

  // Camera follows the fall down only, never back up.
  const targetCam = p.y - VIEW_H * 0.35;
  if (targetCam > e.cameraY) e.cameraY = targetCam;

  // PULSE: a bolt down and a brake on the fall, in the same press.
  // It also resets the rush: the rush is earned by NOT pulsing.
  if (input.pulseBuffered() && e.time >= e.cooldownEndsAt) {
    input.consumePulse();
    e.cooldownEndsAt = e.time + PULSE_COOLDOWN;
    e.rushActive = false;
    e.rushTimer = 0;
    p.vy = p.vy * PULSE_BRAKE - PULSE_LIFT;
    e.bolts.push({ x: p.x, y: p.y + PLAYER_R + 6, vy: BOLT_SPEED, w: BOLT_W, h: BOLT_H });
    sounds?.pulse();
    burst(e, p.x, p.y + PLAYER_R + 4, '#ffffff', 6, 120);
  }

  // DIVE RUSH: fall RUSH_DELAY without a pulse and the rush arms — gems pay
  // double while it lasts. The timer runs only while playing.
  e.rushTimer += dt;
  if (!e.rushActive && e.rushTimer >= RUSH_DELAY) {
    e.rushActive = true;
    addText(e, p.x, p.y - 34, 'DIVE RUSH ×2', '#ffd166', 22);
    sounds?.rush?.();
  }

  e.invuln = Math.max(0, e.invuln - dt);
  e.flash = Math.max(0, e.flash - dt * 1.6);
  e.shieldFlash = Math.max(0, e.shieldFlash - dt * 1.8);
  e.shake = Math.max(0, e.shake - dt * 22);

  updateBolts(e, dt, sounds);
  updateSentries(e, dt);
  updateWorld(e, dt, sounds);
  updateParticles(e, dt);
  updateTexts(e, dt);

  if (e.banner) {
    e.banner.t -= dt;
    if (e.banner.t <= 0) e.banner = null;
  }

  // Wave: every 100 m the shaft gets faster, denser and meaner. The banner
  // is only raised while the fall is alive: a death on the very frame the
  // wave turns must not resurrect a banner over the game-over screen.
  const w = waveOf(depthMeters(e));
  if (w !== e.wave) {
    e.wave = w;
    if (e.state === 'playing') {
      e.banner = { text: `WAVE ${w}`, sub: w === 2 ? 'MINES IN THE SHAFT' : w === 3 ? 'SPIKES ON THE WALLS' : w === 4 ? 'SENTRIES OPEN FIRE' : 'FASTER. DENSER. MEANER.', t: 2.0 };
      sounds?.waveUp();
    }
  }

  ensureDepth(e.world, e.cameraY + VIEW_H + 700, e.wave);
  cullAbove(e.world, e.cameraY);

  // Shield purchase: S (or Shift) trades 3 hull for one absorbed hit.
  if (input.shieldPressed) {
    input.consumeShield();
    buyShield(e, sounds);
  }
  if (input.mutePressed) {
    input.consumeMute();
    sounds?.toggleMute();
  }
}

// The player's pulse bolts: they shatter mines, rubble and hostile bolts, and
// fizzle on ledges. Each kill pays through the multiplier and feeds the chain.
function updateBolts(e, dt, sounds) {
  for (let i = e.bolts.length - 1; i >= 0; i--) {
    const b = e.bolts[i];
    b.y += b.vy * dt;
    let dead = b.y - e.cameraY > VIEW_H + 80;
    if (!dead) {
      for (const m of e.world.mines) {
        if (circleHitsCircle(b.x, b.y + b.h / 2, 8, mineX(e, m), m.y, m.r)) {
          destroyMine(e, m, sounds, true);
          dead = true;
          break;
        }
      }
    }
    if (!dead) {
      for (const r of e.world.rubble) {
        if (circleHitsCircle(b.x, b.y + b.h / 2, 8, r.x, r.y, r.r)) {
          e.world.rubble.splice(e.world.rubble.indexOf(r), 1);
          e.kills += 1;
          award(e, KILL_SCORE, r.x, r.y, 'SHATTERED');
          sounds?.kill();
          burst(e, r.x, r.y, '#ff2d55', 16, 240);
          dead = true;
          break;
        }
      }
    }
    if (!dead) {
      for (const hb of e.world.bolts) {
        if (circleHitsCircle(b.x, b.y + b.h / 2, 8, hb.x, hb.y, 9)) {
          e.world.bolts.splice(e.world.bolts.indexOf(hb), 1);
          e.kills += 1;
          award(e, KILL_SCORE, hb.x, hb.y, 'DEFLECTED');
          sounds?.kill();
          burst(e, hb.x, hb.y, '#ff2d55', 12, 200);
          dead = true;
          break;
        }
      }
    }
    if (!dead) {
      for (const ledge of e.world.ledges) {
        if (ledgeHit(b, ledge)) {
          burst(e, b.x, b.y + b.h, '#5d7d95', 5, 90);
          dead = true;
          break;
        }
      }
    }
    if (dead) e.bolts.splice(i, 1);
  }
}

function ledgeHit(b, ledge) {
  const by = b.y + b.h / 2;
  if (by < ledge.y || by > ledge.y + ledge.h) return false;
  const inLeft = b.x > ledge.x && b.x < ledge.gapX;
  const inRight = b.x > ledge.gapX + ledge.gapW && b.x < ledge.x + ledge.w;
  return inLeft || inRight;
}

function destroyMine(e, mine, sounds, awardPoints) {
  e.world.mines.splice(e.world.mines.indexOf(mine), 1);
  burst(e, mine.x, mine.y, '#ff2d55', 18, 260);
  if (!awardPoints) return;
  e.kills += 1;
  award(e, KILL_SCORE, mine.x, mine.y, 'MINED');
  sounds?.kill();
}

function mineX(e, mine) {
  return mine.baseX + Math.sin(e.time * mine.speed + mine.phase) * mine.sway;
}

// The renderer's view of a mine's swaying x. Same formula, one source of truth.
export function mineScreenX(e, mine) {
  return mineX(e, mine);
}

// Sentries wind up, flash, then fire a slow bolt across the well.
function updateSentries(e, dt) {
  for (const s of e.world.sentries) {
    s.nextShot -= dt;
    if (s.nextShot <= 0.4) s.windup = 1;
    if (s.nextShot <= 0) {
      const dir = s.side === 'left' ? 1 : -1;
      e.world.bolts.push({ x: s.x + dir * 18, y: s.y, vx: dir * SENTRY_BOLT_SPEED, r: 8 });
      s.nextShot = SENTRY_FIRE_INTERVAL / (1 + (e.wave - 1) * 0.06);
      s.windup = 0;
    }
  }
  for (let i = e.world.bolts.length - 1; i >= 0; i--) {
    const b = e.world.bolts[i];
    b.x += b.vx * dt;
    if (b.x < WELL_X - 20 || b.x > WELL_RIGHT + 20) {
      burst(e, Math.max(WELL_X, Math.min(WELL_RIGHT, b.x)), b.y, '#ff2d55', 4, 80);
      e.world.bolts.splice(i, 1);
    }
  }
}

// Collisions, grazes and gems, against the world the player is falling through.
function updateWorld(e, dt, sounds) {
  const p = e.player;

  // Gems: hull and score. A gem is health you can spend later on a shield —
  // but only every third gem heals, so a passive fall cannot out-heal the
  // shaft: gems pay the score, and the hull they buy is earned. While the
  // DIVE RUSH is armed, gems pay double — the rush is the risk, the gems
  // are the payoff.
  for (const g of e.world.gems) {
    if (g.taken) continue;
    if (circleHitsCircle(p.x, p.y, PLAYER_R + 4, g.x, g.y, g.r)) {
      g.taken = true;
      e.gems += 1;
      e.gemHeal += 1;
      if (e.gemHeal >= GEM_HEAL_EVERY) {
        e.gemHeal = 0;
        if (e.hull < HULL_MAX) {
          e.hull += 1;
          // 54 px above the gem, not 26: the 'GEM +50' award text sits at
          // the gem itself, and at 26 the two stacked into one blob.
          addText(e, g.x, g.y - 54, '+1 HULL', '#22e6ff', 18);
        }
      }
      award(e, GEM_SCORE * (e.rushActive ? RUSH_GEM_MULT : 1), g.x, g.y, 'GEM');
      sounds?.gem();
      burst(e, g.x, g.y, '#22e6ff', 10, 170);
    }
  }

  if (e.invuln > 0) {
    grazeCheck(e, sounds);
    return;
  }

  // Ledges: the spiked bar. Only the gap is safe.
  for (const ledge of e.world.ledges) {
    const hitLeft = circleHitsRect(p.x, p.y, PLAYER_R - 2, ledge.x, ledge.y, ledge.gapX - ledge.x, ledge.h);
    const hitRight = circleHitsRect(p.x, p.y, PLAYER_R - 2, ledge.gapX + ledge.gapW, ledge.y, ledge.x + ledge.w - (ledge.gapX + ledge.gapW), ledge.h);
    if (hitLeft || hitRight) {
      takeHit(e, 'SPIKED ON A LEDGE', sounds);
      return;
    }
  }
  for (const m of e.world.mines) {
    if (circleHitsCircle(p.x, p.y, PLAYER_R - 2, mineX(e, m), m.y, m.r - 2)) {
      destroyMine(e, m, null, false); // the mine blows up, but dying on it pays nothing
      takeHit(e, 'MINED', sounds);
      return;
    }
  }
  for (const s of e.world.spikes) {
    const rx = s.side === 'left' ? WELL_X : WELL_RIGHT - SPIKE_LEN;
    if (circleHitsRect(p.x, p.y, PLAYER_R - 2, rx, s.y - 9, SPIKE_LEN, 18)) {
      takeHit(e, 'SHREDDED BY SPIKES', sounds);
      return;
    }
  }
  for (const r of e.world.rubble) {
    if (circleHitsCircle(p.x, p.y, PLAYER_R - 2, r.x, r.y, r.r - 2)) {
      takeHit(e, 'CRUSHED ON RUBBLE', sounds);
      return;
    }
  }
  for (const s of e.world.sentries) {
    if (circleHitsCircle(p.x, p.y, PLAYER_R - 2, s.x, s.y, 15)) {
      takeHit(e, 'SLAMMED A SENTRY', sounds);
      return;
    }
  }
  for (const hb of e.world.bolts) {
    if (circleHitsCircle(p.x, p.y, PLAYER_R - 2, hb.x, hb.y, hb.r)) {
      takeHit(e, 'CAUGHT BY A BOLT', sounds);
      return;
    }
  }

  grazeCheck(e, sounds);
}

// Passing close to a hazard without touching it pays: a graze feeds the chain.
function grazeCheck(e, sounds) {
  const p = e.player;
  const near = (x, y, r, entity) => {
    if (entity.grazed) return;
    const d = Math.hypot(p.x - x, p.y - y) - r - PLAYER_R;
    if (d > 0 && d < GRAZE_DIST) {
      entity.grazed = true;
      e.grazes += 1;
      award(e, GRAZE_SCORE, p.x, p.y - 26, 'GRAZE');
      sounds?.graze();
    }
  };
  for (const m of e.world.mines) near(mineX(e, m), m.y, m.r, m);
  for (const s of e.world.spikes) near(s.side === 'left' ? WELL_X + 8 : WELL_RIGHT - 8, s.y, 12, s);
  for (const r of e.world.rubble) near(r.x, r.y, r.r, r);
  for (const hb of e.world.bolts) near(hb.x, hb.y, hb.r, hb);
}

// One hit: the shield eats it, or hull pays and the chain resets. At zero hull
// the fall ends, and the cause is written on the screen. Any hit — absorbed
// or not — also kills the DIVE RUSH: the rush is earned by staying clean.
function takeHit(e, cause, sounds) {
  const p = e.player;
  e.rushActive = false;
  e.rushTimer = 0;
  if (e.shield) {
    e.shield = false;
    e.invuln = 1.2;
    e.flash = 0.35;
    e.shieldFlash = 1; // the cyan ring burst the renderer draws on absorb
    sounds?.shieldBreak();
    addText(e, p.x, p.y - 34, 'SHIELD DOWN', '#22e6ff', 20);
    burst(e, p.x, p.y, '#22e6ff', 16, 220);
    return;
  }
  e.hull -= 1;
  e.chain = 0;
  e.invuln = HIT_INVULN;
  e.flash = 1;
  e.shake = SHAKE_MAX;
  sounds?.hit();
  burst(e, p.x, p.y, '#ff2d55', 20, 280);
  if (e.hull <= 0) {
    e.hull = 0;
    e.state = 'dead';
    e.deathCause = cause;
    e.banner = null; // the death screen speaks alone; no wave banner over it
    e.texts = []; // floating texts die with the run — the 0.93 wash is not opaque
    e.hiScore = Math.max(e.hiScore, score(e));
    sounds?.gameOver();
    return;
  }
  addText(e, p.x, p.y - 34, '−1 HULL', '#ff2d55', 22);
}

function updateParticles(e, dt) {
  for (let i = e.particles.length - 1; i >= 0; i--) {
    const pt = e.particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 300 * dt;
    if (pt.life <= 0) e.particles.splice(i, 1);
  }
}

function updateTexts(e, dt) {
  for (let i = e.texts.length - 1; i >= 0; i--) {
    const t = e.texts[i];
    t.life -= dt;
    t.y -= 34 * dt;
    if (t.life <= 0) e.texts.splice(i, 1);
  }
}
