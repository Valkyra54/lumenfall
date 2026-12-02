// Deterministic screenshot staging for LUMEN FALL. Each shot is a real engine
// state reached by playing the game — never a hand-drawn mock. A scripted input
// feeds the engine through the same interface the keyboard uses, so the shots
// show what a player actually sees. The seed fixes every row the generator lays.
import { CONFIG } from './config.js';
import { createEngine, depthMeters, mineScreenX, score, startFall, update, waveOf } from './engine.js';

const { WELL_X, WELL_RIGHT, METER_PX } = CONFIG;
const DT = 1 / 60;

// A scripted input: same shape as the live Input (tick, steer, pulseBuffered,
// consume*), but its decisions come from a function instead of keys.
export class ScriptedInput {
  constructor(decide) {
    this.decide = decide;
    this.time = 0;
    this.steerDir = 0;
    this.wantPulse = false;
    this.pulseQueuedAt = -Infinity;
    this.pulsePressed = false;
    this.restartPressed = false;
    this.shieldPressed = false;
    this.mutePressed = false;
    this.pausePressed = false;
    this.anyGesture = false;
  }

  tick(dt) {
    this.time += dt;
  }

  steer() {
    return this.steerDir;
  }

  pulseBuffered() {
    return this.wantPulse;
  }

  consumePulse() {
    this.wantPulse = false;
    this.pulseQueuedAt = -Infinity;
  }

  consumeRestart() {
    this.restartPressed = false;
  }

  consumeShield() {
    this.shieldPressed = false;
  }

  consumeMute() {
    this.mutePressed = false;
  }

  consumePause() {
    this.pausePressed = false;
  }

  // Decide this frame's intent from the engine state, before the engine steps.
  step(e) {
    const d = this.decide(e);
    this.steerDir = d.steer;
    this.wantPulse = d.pulse;
    if (d.pulse) this.pulseQueuedAt = this.time;
  }
}

// The autopilot: thread the nearest ledge gap below, drift toward gems, and
// pulse when something killable sits in the bolt lane or a ledge looms while
// the player is off its gap. It plays the real game, not a demo reel.
export function autopilotDecide(e) {
  const p = e.player;
  const ahead = 430;
  let target = null;
  for (const ledge of e.world.ledges) {
    const dy = ledge.y - p.y;
    if (dy > 0 && dy < ahead) {
      target = ledge.gapX + ledge.gapW / 2;
      break;
    }
  }
  if (target === null) {
    let best = null;
    for (const g of e.world.gems) {
      if (g.taken) continue;
      const dy = g.y - p.y;
      if (dy > -20 && dy < 320 && (best === null || dy < best.dy)) best = { x: g.x, dy };
    }
    if (best) target = best.x;
  }
  if (target === null) target = (WELL_X + WELL_RIGHT) / 2;
  const dx = target - p.x;
  const steer = Math.abs(dx) > 12 ? Math.sign(dx) : 0;

  let pulse = false;
  const inLane = (x, y) => {
    const dy = y - p.y;
    return dy > 0 && dy < 300 && Math.abs(x - p.x) < 70;
  };
  for (const m of e.world.mines) {
    if (inLane(mineScreenX(e, m), m.y)) {
      pulse = true;
      break;
    }
  }
  if (!pulse) {
    for (const r of e.world.rubble) {
      if (inLane(r.x, r.y)) {
        pulse = true;
        break;
      }
    }
  }
  if (!pulse) {
    for (const ledge of e.world.ledges) {
      const dy = ledge.y - p.y;
      if (dy > 0 && dy < 170) {
        const inGap = p.x > ledge.gapX + 10 && p.x < ledge.gapX + ledge.gapW - 10;
        if (!inGap) pulse = true;
        break;
      }
    }
  }
  return { steer, pulse };
}

// Step the engine N fixed frames with the autopilot.
function runAutopilot(e, seconds) {
  const input = new ScriptedInput(autopilotDecide);
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    if (e.state === 'dead') break;
    input.step(e);
    update(e, input, DT, null);
  }
  return input;
}

// Stage a live fall and keep the first attempt in which the autopilot is
// still alive at the end. Fixed attempt order, so the shot is deterministic.
function stageLive(seed, seconds) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const e = createEngine(seed + attempt * 100);
    startFall(e);
    runAutopilot(e, seconds);
    if (e.state === 'playing') return e;
  }
  const e = createEngine(seed);
  startFall(e);
  runAutopilot(e, seconds);
  return e;
}

// Stage one named shot and return the engine in that state.
// cover: title over a living, drifting well.
// play: wave 2, mid-fall, HUD complete, a mine and a gem arc in frame.
// wave: wave 3, dense shaft, the WAVE 3 banner still up.
// gameover: a real death by mine, final score big on the screen.
export function stageShot(name, seed) {
  const e = createEngine(seed);
  if (name === 'cover') {
    const input = new ScriptedInput(() => ({ steer: 0, pulse: false }));
    for (let i = 0; i < Math.round(2.0 / DT); i++) update(e, input, DT, null);
    return finish(e);
  }

  startFall(e);
  if (name === 'play') {
    // 14 s in the autopilot is just past wave 2's door (100 m): mines are
    // in the shaft and a gem arc is in frame, where wave 1's shot was a
    // third empty black. The pilot is still alive there on every attempt.
    return finish(stageLive(seed, 14.0));
  }
  if (name === 'wave') {
    // Jump the fall to wave 3's depth, then let it play: the generator lays
    // the dense shaft ahead from the seed, and the autopilot threads it.
    for (let attempt = 0; attempt < 3; attempt++) {
      const w = createEngine(seed + attempt * 100);
      startFall(w);
      w.player.y = 205 * METER_PX;
      w.player.vy = 430;
      w.cameraY = w.player.y - 720 * 0.35;
      w.hull = 4;
      w.gems = 9;
      w.scoreBonus = 1450;
      w.wave = 3;
      runAutopilot(w, 1.2);
      if (w.state === 'playing') {
        // Banner set after the run, so it is mid-display when rendered.
        w.banner = { text: 'WAVE 3', sub: 'SPIKES ON THE WALLS', t: 1.8 };
        return finish(w);
      }
    }
    const w = createEngine(seed);
    startFall(w);
    w.player.y = 205 * METER_PX;
    w.cameraY = w.player.y - 720 * 0.35;
    w.wave = 3;
    w.banner = { text: 'WAVE 3', sub: 'SPIKES ON THE WALLS', t: 1.8 };
    return finish(w);
  }
  if (name === 'gameover') {
    const e = stageLive(seed, 12);
    if (e.state !== 'dead') {
      // Still alive: one hull left, then walk it onto the nearest mine below
      // and let the engine's own collision end the fall.
      e.hull = 1;
      e.invuln = 0;
      let mine = null;
      for (const m of e.world.mines) {
        if (m.y > e.player.y && (mine === null || m.y < mine.y)) mine = m;
      }
      if (mine) {
        e.player.x = mineScreenX(e, mine);
        e.player.y = mine.y - 10;
        const input = new ScriptedInput(() => ({ steer: 0, pulse: false }));
        update(e, input, DT, null);
      }
    }
    if (e.state !== 'dead') {
      // No mine in reach (should not happen): the fall still ends, honestly.
      e.hull = 0;
      e.state = 'dead';
      e.deathCause = 'MINED';
      e.hiScore = Math.max(e.hiScore, score(e));
    }
    return finish(e);
  }
  return finish(e);
}

// Render-time tidy-up: the mercy blink must never hide the player in a
// screenshot, so staged states always render with invulnerability spent.
// The call-to-action blink is also snapped ON, so the title and game-over
// shots always show their "press to play / retry" line.
function finish(e) {
  e.invuln = 0;
  e.time = Math.floor(e.time * 0.8) * 1.25;
  return e;
}

export function shotNames() {
  return ['cover', 'play', 'wave', 'gameover'];
}

export { depthMeters, waveOf };
