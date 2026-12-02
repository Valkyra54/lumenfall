// LUMEN FALL — deterministic engine tests for DIVE RUSH + idle death.
//
// Runs the real engine in Node (no browser, no wall clock): a scripted input
// steps the simulation at fixed 1/60 s frames, so every assertion below is
// reproducible from the seed. The browser playtest covers the same rush
// behaviour live; this file covers the legs a live run cannot pin down
// (a hit resetting the rush, and the idle-death clock).
import { CONFIG } from './game/src/config.js';
import { createEngine, depthMeters, score, startFall, update } from './game/src/engine.js';
import { ScriptedInput } from './game/src/shots.js';

const DT = 1 / 60;
const { RUSH_DELAY } = CONFIG;

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

function step(e, input, frames) {
  for (let i = 0; i < frames; i++) {
    input.step(e);
    update(e, input, DT, null);
    if (e.state === 'dead') break;
  }
}

const noInput = new ScriptedInput(() => ({ steer: 0, pulse: false }));

// 1. The rush arms after RUSH_DELAY without a pulse. The opening is a
// tutorial (training ledges are safe for a centred fall), so the first
// 1.5 s of the fall is hit-free and the rush is discoverable there.
{
  const e = createEngine(7);
  startFall(e);
  step(e, noInput, Math.round(1.0 / DT));
  assert(!e.rushActive, 'rush armed too early (before 1.5 s)');
  step(e, noInput, Math.round(1.0 / DT));
  assert(e.rushActive, 'rush did not arm after 1.5 s without a pulse');
  assert(e.state === 'playing', 'player died before the rush could arm');
  console.log('rush arms after 1.5 s without a pulse: OK');
}

// 2. A gem pays double while the rush is armed (50 x 2, chain 0 -> x1),
// and the plain 50 once the rush is gone.
{
  const e = createEngine(7);
  startFall(e);
  step(e, noInput, Math.round(2.0 / DT));
  assert(e.rushActive, 'rush not armed for the gem test');
  e.chain = 0;
  const before = e.scoreBonus;
  const gemsBefore = e.gems;
  e.world.gems = []; // only the placed gem can pay in this window
  e.world.gems.push({ x: e.player.x, y: e.player.y + 10, r: 12, taken: false, phase: 0 });
  step(e, noInput, 3);
  assert(e.gems === gemsBefore + 1, 'placed gem was not collected');
  assert(e.scoreBonus - before === 100, `rush gem paid ${e.scoreBonus - before}, expected 100`);
  console.log('rush gem pays 100 (2x): OK');
}

// 3. One pulse resets the rush; the next gem pays the plain 50.
{
  const e = createEngine(7);
  startFall(e);
  step(e, noInput, Math.round(2.0 / DT));
  assert(e.rushActive, 'rush not armed for the pulse-reset test');
  const pulsing = new ScriptedInput(() => ({ steer: 0, pulse: true }));
  step(e, pulsing, 2);
  assert(!e.rushActive, 'pulse did not reset the rush');
  e.chain = 0;
  const before = e.scoreBonus;
  const gemsBefore = e.gems;
  e.world.gems = []; // only the placed gem can pay in this window
  e.world.gems.push({ x: e.player.x, y: e.player.y + 10, r: 12, taken: false, phase: 0 });
  step(e, noInput, 3);
  assert(e.gems === gemsBefore + 1, 'placed gem was not collected (plain)');
  assert(e.scoreBonus - before === 50, `plain gem paid ${e.scoreBonus - before}, expected 50`);
  console.log('pulse resets the rush, gem pays 50 again: OK');
}

// 4. A hit resets the rush and costs 1 hull (shield not involved).
{
  const e = createEngine(7);
  startFall(e);
  step(e, noInput, Math.round(2.0 / DT));
  assert(e.rushActive, 'rush not armed for the hit-reset test');
  e.hull = 3;
  e.invuln = 0;
  // Clear the shaft so the placed mine is the only thing that can hit.
  e.world.ledges = [];
  e.world.mines = [];
  e.world.bolts = [];
  e.world.gems = [];
  e.world.mines.push({
    x: e.player.x, y: e.player.y, r: 16, baseX: e.player.x, sway: 0, phase: 0, speed: 1,
  });
  step(e, noInput, 2);
  assert(!e.rushActive, 'hit did not reset the rush');
  assert(e.hull === 2, `hit did not cost hull (hull ${e.hull})`);
  assert(e.state === 'playing', 'hit killed the player outright');
  console.log('hit resets the rush and costs 1 hull: OK');
}

// 5. Idle death: a fall with no input at all must end before wave 4.
{
  const e = createEngine(7);
  startFall(e);
  let frames = 0;
  while (e.state !== 'dead' && frames < 60 * 60) {
    noInput.step(e);
    update(e, noInput, DT, null);
    frames++;
  }
  const t = frames / 60;
  assert(e.state === 'dead', 'idle player never died (no threat)');
  assert(e.wave < 4, `idle player reached wave ${e.wave} (must die before wave 4)`);
  console.log(`idle death: wave ${e.wave}, depth ${depthMeters(e)}m, score ${score(e)}, after ${t.toFixed(1)}s: OK`);
}

console.log('RUSH UNIT TESTS PASS');
