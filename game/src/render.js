// LUMEN FALL — everything the judge sees. One canvas, one logical 960x720 box
// scaled to the window. Dark field, three neon colours, thick shapes: white is the
// player and safe, red is hazard, cyan is gems, walls and shield. Glow is a
// hierarchy, never a flood — an explosion must never hide the next threat.
import { CONFIG } from './config.js';
import { depthMeters, mineScreenX, multiplier, score } from './engine.js';

const { VIEW_W, VIEW_H, WELL_X, WELL_W, WELL_RIGHT, COLORS, METER_PX, PLAYER_R } = CONFIG;

function font(weight, px) {
  return `${weight} ${px}px system-ui, 'Segoe UI', sans-serif`;
}

function mono(weight, px) {
  return `${weight} ${px}px ui-monospace, 'SF Mono', Menlo, monospace`;
}

export function render(ctx, e) {
  ctx.save();
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);

  // Screen shake on hits: a small offset that decays in the engine.
  if (e.shake > 0.2) {
    const s = e.shake;
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  }

  drawBackground(ctx, e);
  drawWell(ctx, e);
  if (e.state === 'playing' && e.rushActive) drawRushLines(ctx, e);
  if (e.state !== 'title') {
    drawEntities(ctx, e);
    drawPlayer(ctx, e);
    drawParticles(ctx, e);
    drawTexts(ctx, e);
  }
  drawHud(ctx, e);
  if (e.banner) drawBanner(ctx, e);
  if (e.state === 'title') drawTitle(ctx, e);
  if (e.state === 'dead') drawGameOver(ctx, e);
  if (e.paused) drawPaused(ctx, e);

  // Damage flash: a red wash that fades, never a wall of colour.
  if (e.flash > 0) {
    ctx.fillStyle = `rgba(255, 45, 85, ${(e.flash * 0.22).toFixed(3)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  ctx.restore();
}

// DIVE RUSH speed lines: thin vertical streaks scrolling fast down the well,
// so the rush reads as speed, not as a HUD label alone. Deterministic in
// e.time, so a staged screenshot shows the same streaks every render.
function drawRushLines(ctx, e) {
  ctx.save();
  ctx.strokeStyle = 'rgba(234, 246, 255, 0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const x = WELL_X + ((i * 97 + 53) % WELL_W);
    const y = ((i * 173 + e.time * 1400) % (VIEW_H + 120)) - 60;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 46 + (i % 3) * 22);
    ctx.stroke();
  }
  ctx.restore();
}

// ---- backdrop: near-black field, a slow grid, depth ticks on the wall ----

function drawBackground(ctx, e) {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // A faint vertical grid scrolls with the fall: the signature motif, and the
  // only thing that moves when the player is between hazards.
  const grid = 80;
  const off = (-e.cameraY % grid + grid) % grid;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = WELL_X; x <= WELL_RIGHT; x += grid) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, VIEW_H);
  }
  for (let y = off; y <= VIEW_H; y += grid) {
    ctx.moveTo(WELL_X, y);
    ctx.lineTo(WELL_RIGHT, y);
  }
  ctx.stroke();
  // Soft depth glow at the bottom of the shaft: the fall has a direction.
  const grad = ctx.createLinearGradient(0, VIEW_H - 180, 0, VIEW_H);
  grad.addColorStop(0, 'rgba(34, 230, 255, 0)');
  grad.addColorStop(1, 'rgba(34, 230, 255, 0.07)');
  ctx.fillStyle = grad;
  ctx.fillRect(WELL_X, VIEW_H - 180, WELL_W, 180);
}

function drawWell(ctx, e) {
  const toY = (worldY) => worldY - e.cameraY;
  // Depth ticks every 50 m on the left wall, so the fall reads as distance.
  ctx.fillStyle = COLORS.dim;
  ctx.font = mono(600, 15);
  ctx.textAlign = 'left';
  const firstMark = Math.floor(e.cameraY / (50 * METER_PX)) * 50 * METER_PX;
  for (let m = firstMark; m < e.cameraY + VIEW_H + 50 * METER_PX; m += 50 * METER_PX) {
    if (m <= 0) continue;
    const y = toY(m);
    ctx.fillRect(WELL_X - 14, y, 14, 2);
    ctx.fillText(`${m / METER_PX}m`, WELL_X - 14, y - 6);
  }
  // Walls: thick dark bars with a single neon edge each.
  ctx.fillStyle = COLORS.wall;
  ctx.fillRect(0, 0, WELL_X - 6, VIEW_H);
  ctx.fillRect(WELL_RIGHT + 6, 0, VIEW_W - WELL_RIGHT - 6, VIEW_H);
  ctx.fillStyle = COLORS.wallEdge;
  ctx.fillRect(WELL_X - 6, 0, 4, VIEW_H);
  ctx.fillRect(WELL_RIGHT + 2, 0, 4, VIEW_H);
  // Wall studs: small ticks that make the fall speed readable.
  ctx.fillStyle = 'rgba(34, 230, 255, 0.25)';
  const studOff = (-e.cameraY % 120 + 120) % 120;
  for (let y = studOff; y < VIEW_H; y += 120) {
    ctx.fillRect(WELL_X - 12, y, 6, 26);
    ctx.fillRect(WELL_RIGHT + 6, y, 6, 26);
  }
}

// ---- entities ----

function drawEntities(ctx, e) {
  const toY = (worldY) => worldY - e.cameraY;
  const onScreen = (y) => y > -80 && y < VIEW_H + 80;

  // Gems: cyan diamonds, bobbing, the only thing in the well that pays.
  for (const g of e.world.gems) {
    if (g.taken || !onScreen(toY(g.y))) continue;
    const bob = Math.sin(e.time * 2.4 + g.phase) * 3;
    const y = toY(g.y) + bob;
    ctx.save();
    ctx.translate(g.x, y);
    ctx.rotate(Math.PI / 4);
    ctx.shadowColor = COLORS.gem;
    ctx.shadowBlur = 14;
    ctx.fillStyle = COLORS.gem;
    ctx.fillRect(-8, -8, 16, 16);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d9fbff';
    ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }

  // Ledges: dark bars, red spike teeth on top, one gap to thread.
  for (const ledge of e.world.ledges) {
    const y = toY(ledge.y);
    if (!onScreen(y)) continue;
    ctx.fillStyle = '#131a26';
    ctx.fillRect(ledge.x, y, ledge.gapX - ledge.x, ledge.h);
    ctx.fillRect(ledge.gapX + ledge.gapW, y, ledge.x + ledge.w - (ledge.gapX + ledge.gapW), ledge.h);
    // Spike teeth along the top of each segment.
    ctx.fillStyle = COLORS.hazard;
    for (const [sx, sw] of [[ledge.x, ledge.gapX - ledge.x], [ledge.gapX + ledge.gapW, ledge.x + ledge.w - (ledge.gapX + ledge.gapW)]]) {
      for (let x = sx + 4; x < sx + sw - 4; x += 18) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 9, y - 12);
        ctx.lineTo(x + 18, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Mines: red spiked orbs, pulsing glow, drifting on their sway.
  for (const m of e.world.mines) {
    const y = toY(m.y);
    if (!onScreen(y)) continue;
    const x = mineScreenX(e, m);
    const pulse = 1 + Math.sin(e.time * 5 + m.phase) * 0.08;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = COLORS.hazard;
    ctx.shadowBlur = 16;
    ctx.fillStyle = COLORS.hazard;
    ctx.beginPath();
    ctx.arc(0, 0, m.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Spikes.
    ctx.strokeStyle = COLORS.hazard;
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + m.phase;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * m.r * 0.8, Math.sin(a) * m.r * 0.8);
      ctx.lineTo(Math.cos(a) * (m.r + 8), Math.sin(a) * (m.r + 8));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd7de';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Wall spikes: red triangles jutting into the shaft.
  for (const s of e.world.spikes) {
    const y = toY(s.y);
    if (!onScreen(y)) continue;
    ctx.fillStyle = COLORS.hazard;
    ctx.beginPath();
    if (s.side === 'left') {
      ctx.moveTo(WELL_X, y - 11);
      ctx.lineTo(WELL_X + CONFIG.SPIKE_LEN, y);
      ctx.lineTo(WELL_X, y + 11);
    } else {
      ctx.moveTo(WELL_RIGHT, y - 11);
      ctx.lineTo(WELL_RIGHT - CONFIG.SPIKE_LEN, y);
      ctx.lineTo(WELL_RIGHT, y + 11);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Sentries: wall-mounted guns with a red eye; the eye flares while winding up.
  for (const s of e.world.sentries) {
    const y = toY(s.y);
    if (!onScreen(y)) continue;
    ctx.fillStyle = '#1a1216';
    ctx.fillRect(s.x - 14, y - 14, 28, 28);
    ctx.strokeStyle = COLORS.hazard;
    ctx.lineWidth = 3;
    ctx.strokeRect(s.x - 14, y - 14, 28, 28);
    ctx.save();
    ctx.shadowColor = COLORS.hazard;
    ctx.shadowBlur = s.windup ? 22 : 8;
    ctx.fillStyle = s.windup ? '#ffffff' : COLORS.hazard;
    ctx.beginPath();
    ctx.arc(s.x, y, s.windup ? 8 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Barrel pointing across the well.
    ctx.strokeStyle = COLORS.hazard;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x, y);
    ctx.lineTo(s.x + (s.side === 'left' ? 22 : -22), y);
    ctx.stroke();
  }

  // Rubble: cracked blocks. The cracks say "shoot me".
  for (const r of e.world.rubble) {
    const y = toY(r.y);
    if (!onScreen(y)) continue;
    ctx.fillStyle = '#232a38';
    ctx.strokeStyle = COLORS.hazard;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, y, r.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r.x - 10, y - 6);
    ctx.lineTo(r.x - 2, y + 2);
    ctx.lineTo(r.x + 6, y - 8);
    ctx.moveTo(r.x - 4, y + 10);
    ctx.lineTo(r.x + 4, y + 2);
    ctx.stroke();
  }

  // Hostile sentry bolts: red orbs with a short trail.
  for (const b of e.world.bolts) {
    const y = toY(b.y);
    if (!onScreen(y)) continue;
    ctx.save();
    ctx.shadowColor = COLORS.hazard;
    ctx.shadowBlur = 12;
    ctx.fillStyle = COLORS.hazard;
    ctx.beginPath();
    ctx.arc(b.x, y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // The player's own pulse bolts: white-hot, short and fast.
  for (const b of e.bolts) {
    const y = toY(b.y);
    if (!onScreen(y)) continue;
    ctx.save();
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(b.x - b.w / 2, y, b.w, b.h);
    ctx.fillStyle = '#9beaff';
    ctx.fillRect(b.x - 2, y, 4, b.h);
    ctx.restore();
  }
}

// ---- the player: a white ring with a bright core. Invulnerable, it blinks. ----

function drawPlayer(ctx, e) {
  const p = e.player;
  const y = p.y - e.cameraY;
  if (y < -40 || y > VIEW_H + 40) return;
  if (e.invuln > 0 && Math.floor(e.time * 12) % 2 === 0) return; // mercy blink
  ctx.save();
  ctx.translate(p.x, y);
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 18;
  ctx.fillStyle = COLORS.player;
  ctx.beginPath();
  ctx.arc(0, 0, PLAYER_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = COLORS.playerCore;
  ctx.beginPath();
  ctx.arc(0, 0, 6, 0, Math.PI * 2);
  ctx.fill();
  // A small downward fin: the fall has a direction, and the player points it.
  ctx.fillStyle = COLORS.player;
  ctx.beginPath();
  ctx.moveTo(-6, 8);
  ctx.lineTo(0, 22);
  ctx.lineTo(6, 8);
  ctx.closePath();
  ctx.fill();
  if (e.shield) {
    ctx.save();
    ctx.shadowColor = COLORS.gem;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = COLORS.gem;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_R + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  // Shield absorb: an expanding cyan ring that says the hit was eaten.
  if (e.shieldFlash > 0) {
    ctx.save();
    ctx.globalAlpha = e.shieldFlash;
    ctx.strokeStyle = COLORS.gem;
    ctx.lineWidth = 5;
    ctx.shadowColor = COLORS.gem;
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_R + 9 + (1 - e.shieldFlash) * 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawParticles(ctx, e) {
  for (const pt of e.particles) {
    const a = Math.max(0, pt.life / pt.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - e.cameraY - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
}

function drawTexts(ctx, e) {
  ctx.textAlign = 'center';
  for (const t of e.texts) {
    ctx.globalAlpha = Math.max(0, Math.min(1, t.life));
    ctx.font = font(800, t.size);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y - e.cameraY);
  }
  ctx.globalAlpha = 1;
}

// ---- HUD: score huge centre-top, hull icons top-left, wave big top-right ----

function drawHud(ctx, e) {
  if (e.state !== 'playing') return; // title and game-over have their own screens
  const mult = multiplier(e);
  // A dark pill behind the score block: ledges and gems scroll behind this
  // corner of the screen, and the number must win against all of them. The
  // pill is near-opaque now: at 0.55 the red spike teeth still showed through
  // and struck the depth line at 300px.
  ctx.fillStyle = 'rgba(4, 5, 10, 0.85)';
  ctx.fillRect(VIEW_W / 2 - 170, 6, 340, 140);
  // Score, giant, centre-top: the number the whole game is about.
  ctx.textAlign = 'center';
  ctx.font = mono(800, 64);
  ctx.fillStyle = COLORS.text;
  ctx.shadowColor = 'rgba(34, 230, 255, 0.55)';
  ctx.shadowBlur = 16;
  ctx.fillText(String(score(e)), VIEW_W / 2, 74);
  ctx.shadowBlur = 0;
  // Depth and multiplier, small, directly under the score. Bright enough to
  // read over the pill at 300px — the old dim grey lost to the world.
  ctx.font = mono(600, 17);
  ctx.fillStyle = '#a8c8dc';
  ctx.fillText(`${depthMeters(e)}m  ·  x${mult}`, VIEW_W / 2, 100);
  // DIVE RUSH: gold, on its own line under the depth, only while armed.
  if (e.rushActive) {
    ctx.font = mono(700, 18);
    ctx.fillStyle = COLORS.gold;
    ctx.fillText('DIVE RUSH ×2', VIEW_W / 2, 130);
  }

  // Hull: cyan diamonds, top-left, one per hull. Empty slots are outlines.
  for (let i = 0; i < CONFIG.HULL_MAX; i++) {
    const x = 28 + i * 34;
    const y = 30;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    if (i < e.hull) {
      ctx.shadowColor = COLORS.gem;
      ctx.shadowBlur = 10;
      ctx.fillStyle = COLORS.gem;
      ctx.fillRect(-8, -8, 16, 16);
    } else {
      ctx.strokeStyle = 'rgba(93, 125, 149, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-8, -8, 16, 16);
    }
    ctx.restore();
  }
  ctx.textAlign = 'left';
  ctx.font = mono(700, 14);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('HULL', 24, 62);

  // Wave: big, top-right.
  ctx.textAlign = 'right';
  ctx.font = font(800, 40);
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`WAVE ${e.wave}`, VIEW_W - 24, 52);
  ctx.font = mono(600, 15);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`${e.gems} GEMS`, VIEW_W - 24, 76);

  // Shield offer: only when it is a real decision (affordable, unshielded).
  if (e.state === 'playing' && !e.shield && e.hull > CONFIG.SHIELD_COST) {
    ctx.textAlign = 'left';
    ctx.font = font(700, 17);
    ctx.fillStyle = COLORS.gem;
    ctx.fillText(`[S] SHIELD  −${CONFIG.SHIELD_COST} HULL`, 24, VIEW_H - 22);
  }
  // Cooldown pip: a thin bar under the score while the pulse recharges.
  if (e.state === 'playing' && e.time < e.cooldownEndsAt) {
    const frac = 1 - (e.cooldownEndsAt - e.time) / CONFIG.PULSE_COOLDOWN;
    ctx.fillStyle = 'rgba(234, 246, 255, 0.25)';
    ctx.fillRect(VIEW_W / 2 - 60, 108, 120, 4);
    ctx.fillStyle = COLORS.text;
    ctx.fillRect(VIEW_W / 2 - 60, 108, 120 * Math.max(0, Math.min(1, frac)), 4);
  }
}

function drawBanner(ctx, e) {
  const b = e.banner;
  const a = Math.max(0, Math.min(1, b.t));
  ctx.save();
  ctx.globalAlpha = a;
  ctx.textAlign = 'center';
  ctx.font = font(800, 58);
  ctx.fillStyle = COLORS.text;
  ctx.shadowColor = COLORS.wallEdge;
  ctx.shadowBlur = 22;
  ctx.fillText(b.text, VIEW_W / 2, VIEW_H / 2 - 10);
  ctx.shadowBlur = 0;
  ctx.font = font(600, 20);
  ctx.fillStyle = COLORS.gem;
  ctx.fillText(b.sub, VIEW_W / 2, VIEW_H / 2 + 24);
  ctx.restore();
}

// ---- title: the cover. Big name, one-line rules, one button to press. ----

function drawTitle(ctx, e) {
  ctx.fillStyle = 'rgba(4, 5, 10, 0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.font = font(800, 92);
  ctx.fillStyle = COLORS.text;
  ctx.shadowColor = COLORS.wallEdge;
  ctx.shadowBlur = 30;
  ctx.fillText('LUMEN', VIEW_W / 2, 250);
  ctx.fillText('FALL', VIEW_W / 2, 344);
  ctx.shadowBlur = 0;
  ctx.font = font(600, 22);
  ctx.fillStyle = COLORS.gem;
  ctx.fillText('ONE BUTTON. FALL. PULSE. SURVIVE.', VIEW_W / 2, 396);
  ctx.font = font(500, 19);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('SPACE / CLICK — pulse: shoot down + brake the fall', VIEW_W / 2, 448);
  ctx.fillText('ARROWS / A D — steer   ·   gems are hull   ·   S — shield (−3)', VIEW_W / 2, 478);
  ctx.fillText('NO PULSE FOR 1.5s — DIVE RUSH: gems pay ×2', VIEW_W / 2, 508);
  // Blinking call to action.
  if (Math.floor(e.time * 1.6) % 2 === 0) {
    ctx.font = font(800, 26);
    ctx.fillStyle = COLORS.text;
    ctx.fillText('PRESS SPACE OR CLICK TO DROP', VIEW_W / 2, 560);
  }
  if (e.hiScore > 0) {
    ctx.font = mono(700, 20);
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(`HI-SCORE ${e.hiScore}`, VIEW_W / 2, 610);
  }
}

// ---- pause: the fall frozen, one line to resume. ----

function drawPaused(ctx, e) {
  ctx.fillStyle = 'rgba(4, 5, 10, 0.6)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.font = font(800, 58);
  ctx.fillStyle = COLORS.text;
  ctx.shadowColor = COLORS.wallEdge;
  ctx.shadowBlur = 22;
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
  ctx.shadowBlur = 0;
  ctx.font = font(600, 20);
  ctx.fillStyle = COLORS.gem;
  ctx.fillText('PRESS P OR ESC TO RESUME', VIEW_W / 2, VIEW_H / 2 + 24);
}

// ---- game over: the cause, then the final score, huge. ----

function drawGameOver(ctx, e) {
  // Near-opaque wash: at 0.82 the red spike teeth still showed through and
  // struck the stats line at 300px.
  ctx.fillStyle = 'rgba(10, 1, 3, 0.93)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // A solid panel behind the stats line, so the world can never touch its
  // glyphs whatever frame the death lands on.
  ctx.fillStyle = '#04050a';
  ctx.fillRect(VIEW_W / 2 - 330, 272, 660, 44);
  ctx.textAlign = 'center';
  ctx.font = font(800, 54);
  ctx.fillStyle = COLORS.hazard;
  ctx.shadowColor = COLORS.hazard;
  ctx.shadowBlur = 24;
  ctx.fillText('THE WELL KEEPS YOU', VIEW_W / 2, 210);
  ctx.shadowBlur = 0;
  ctx.font = font(700, 24);
  ctx.fillStyle = COLORS.text;
  ctx.fillText(e.deathCause, VIEW_W / 2, 256);
  ctx.font = mono(700, 20);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`DEPTH ${depthMeters(e)}m   ·   WAVE ${e.wave}   ·   ${e.gems} GEMS   ·   ${e.grazes} GRAZES`, VIEW_W / 2, 300);
  // Final score, the biggest number on the screen. The label sits well clear
  // of the digits: the score's cap height starts far below it.
  ctx.font = font(600, 20);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('FINAL SCORE', VIEW_W / 2, 352);
  ctx.font = mono(800, 110);
  ctx.fillStyle = COLORS.text;
  ctx.shadowColor = 'rgba(34, 230, 255, 0.6)';
  ctx.shadowBlur = 26;
  ctx.fillText(String(score(e)), VIEW_W / 2, 472);
  ctx.shadowBlur = 0;
  if (Math.floor(e.time * 1.6) % 2 === 0) {
    ctx.font = font(800, 26);
    ctx.fillStyle = COLORS.text;
    ctx.fillText('PRESS R OR CLICK — ONE MORE FALL', VIEW_W / 2, 548);
  }
}
