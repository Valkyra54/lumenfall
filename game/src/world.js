// The well: everything the player falls past. One seeded stream lays the shaft out
// row by row ahead of the camera, and rows behind the camera are culled. A row is
// one idea — a ledge with a gap, a mine, a gem arc — and each wave adds a new kind.
import { CONFIG } from './config.js';
import { chance, mulberry32, pick, range, rangeInt } from './random.js';

const { WELL_X, WELL_W, WELL_RIGHT } = CONFIG;

// A row's vertical spacing shrinks as the waves climb, so the shaft gets denser.
function rowSpacing(wave) {
  return Math.max(96, 152 - wave * 7);
}

export function createWorld(seed) {
  return {
    rng: mulberry32(seed),
    nextSpawnY: CONFIG.FIRST_ROW_Y, // first content ~1.2 s into the fall
    trainingLeft: CONFIG.TRAINING_LEDGES, // fair centre gaps before random ones
    ledges: [],
    mines: [],
    spikes: [],
    sentries: [],
    rubble: [],
    gems: [],
    bolts: [], // hostile sentry bolts, moving across the well
  };
}

// Lay rows until the shaft is built down to targetY (world depth, pixels).
export function ensureDepth(world, targetY, wave) {
  while (world.nextSpawnY < targetY) {
    spawnRow(world, world.nextSpawnY, wave);
    world.nextSpawnY += rowSpacing(wave);
  }
}

// Drop every entity that has scrolled far above the camera.
export function cullAbove(world, topY) {
  const keep = (list) => list.filter((e) => e.y > topY - 140);
  world.ledges = keep(world.ledges);
  world.mines = keep(world.mines);
  world.spikes = keep(world.spikes);
  world.sentries = keep(world.sentries);
  world.rubble = keep(world.rubble);
  world.gems = world.gems.filter((g) => !g.taken && g.y > topY - 140);
  world.bolts = world.bolts.filter((b) => b.y > topY - 140 && b.x > WELL_X - 60 && b.x < WELL_RIGHT + 60);
}

// One row at depth y. The wave decides which kinds may appear; the density
// decides how often a row carries a second hazard beside its main idea.
function spawnRow(world, y, wave) {
  const rng = world.rng;

  // Training rows: the first ledges of the fall thread a gap near the
  // centre, so a new player learns the gap with a fair first look. After
  // they run out, every gap is dealt at random.
  if (world.trainingLeft > 0) {
    world.trainingLeft -= 1;
    spawnTrainingLedge(world, y);
    if (chance(rng, 0.4)) spawnGemArc(world, y - 120, 1);
    return;
  }

  if (wave === 1) {
    // Wave 1 used to be 58% pure-gem breather rows: the fall never
    // threatened, and hull sat at max. Now three in four rows are ledges
    // to thread and one in four is a breather.
    if (rng() < 0.75) {
      spawnLedge(world, y, wave);
      if (chance(rng, 0.4)) spawnGemArc(world, y - 120, wave);
    } else {
      spawnGemArc(world, y, wave);
    }
    return;
  }

  const density = Math.min(1.6, CONFIG.DENSITY_BASE + (wave - 1) * CONFIG.DENSITY_PER_WAVE);
  const roll = rng();

  if (roll < 0.42) {
    spawnLedge(world, y, wave);
    if (wave >= 2 && chance(rng, 0.45 * density)) spawnMine(world, y - 46, wave);
    if (chance(rng, 0.4)) spawnGemArc(world, y - 120, wave);
  } else if (roll < 0.62 && wave >= 2) {
    spawnMine(world, y, wave);
    if (chance(rng, 0.5)) spawnMine(world, y + 30, wave);
    if (chance(rng, 0.45)) spawnGemArc(world, y + 90, wave);
  } else if (roll < 0.74 && wave >= 3) {
    spawnSpikes(world, y, wave);
    spawnGemArc(world, y - 60, wave);
  } else if (roll < 0.86 && wave >= 4) {
    spawnSentry(world, y, wave);
    if (chance(rng, 0.5)) spawnGemArc(world, y + 70, wave);
  } else if (roll < 0.94 && wave >= 5) {
    spawnRubble(world, y, wave);
    if (chance(rng, 0.5)) spawnGemArc(world, y - 80, wave);
  } else {
    // Breather row: gems only, a clean line to fly through.
    spawnGemArc(world, y, wave);
  }
}

// A bar across the well with one gap to thread. The bar's top edge is spiked:
// touching any of it costs hull. The gap narrows as the waves climb.
function spawnLedge(world, y, wave) {
  const rng = world.rng;
  const gapW = range(
    rng,
    Math.max(CONFIG.LEDGE_GAP_MIN_FLOOR, CONFIG.LEDGE_GAP_MIN - wave * CONFIG.LEDGE_GAP_MIN_PER_WAVE),
    Math.max(CONFIG.LEDGE_GAP_MAX_FLOOR, CONFIG.LEDGE_GAP_MAX - wave * CONFIG.LEDGE_GAP_MAX_PER_WAVE),
  );
  const gapX = range(rng, WELL_X + 40, WELL_RIGHT - 40 - gapW);
  world.ledges.push({ x: WELL_X, y, w: WELL_W, h: 22, gapX, gapW });
}

// A training ledge: same bar, but the gap sits near the centre of the well
// (the player's drop line), so the first gaps are fair instead of random.
// The jitter (±40) stays inside the narrowest gap's own margin, so a fall
// straight down the centre always threads them.
function spawnTrainingLedge(world, y) {
  const rng = world.rng;
  const gapW = range(rng, CONFIG.LEDGE_GAP_MIN, CONFIG.LEDGE_GAP_MAX);
  const centre = (WELL_X + WELL_RIGHT) / 2;
  const gapX = Math.max(
    WELL_X + 40,
    Math.min(WELL_RIGHT - 40 - gapW, centre - gapW / 2 + range(rng, -40, 40)),
  );
  world.ledges.push({ x: WELL_X, y, w: WELL_W, h: 22, gapX, gapW });
}

// A drifting red mine. Its horizontal sway is a phase, so two mines never sync.
function spawnMine(world, y, wave) {
  const rng = world.rng;
  world.mines.push({
    x: range(rng, WELL_X + 60, WELL_RIGHT - 60),
    y,
    r: CONFIG.MINE_R,
    baseX: 0,
    sway: range(rng, 18, 46),
    phase: rng() * Math.PI * 2,
    speed: range(rng, 0.7, 1.1 + wave * 0.05),
  });
  const mine = world.mines[world.mines.length - 1];
  mine.baseX = mine.x;
}

// Spikes jut from one wall. They guard a stretch of shaft, not a single point.
function spawnSpikes(world, y, wave) {
  const rng = world.rng;
  const side = pick(rng, ['left', 'right']);
  const count = rangeInt(rng, 2, 3);
  for (let i = 0; i < count; i++) {
    world.spikes.push({ x: side === 'left' ? WELL_X : WELL_RIGHT, y: y + i * 34, side });
  }
}

// A sentry bolted to a wall. It fires slow red bolts across the well; the shot is
// telegraphed by a flash before it leaves.
function spawnSentry(world, y, wave) {
  const rng = world.rng;
  const side = pick(rng, ['left', 'right']);
  world.sentries.push({
    x: side === 'left' ? WELL_X + 12 : WELL_RIGHT - 12,
    y,
    side,
    nextShot: range(rng, 0.8, 1.6),
    windup: 0, // >0 while telegraphing the next shot
  });
}

// A cracked block floating in the shaft. Solid and deadly to touch, but one pulse
// bolt shatters it — the reason to shoot even when nothing is chasing you.
function spawnRubble(world, y, wave) {
  const rng = world.rng;
  world.rubble.push({
    x: range(rng, WELL_X + 90, WELL_RIGHT - 90),
    y,
    r: CONFIG.RUBBLE_R,
  });
}

// An arc of 3–5 gems. Sometimes the arc threads a gap, sometimes it hugs a mine:
// the gems are the risk, and the hull they pay is the reward.
function spawnGemArc(world, y, wave) {
  const rng = world.rng;
  const n = rangeInt(rng, 3, 5);
  const cx = range(rng, WELL_X + 120, WELL_RIGHT - 120);
  const spread = range(rng, 46, 70);
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2 - 1; // -1..1 across the arc
    world.gems.push({
      x: cx + t * spread,
      y: y + Math.abs(t) * 26,
      r: 12,
      taken: false,
      phase: rng() * Math.PI * 2,
    });
  }
}

// ---- collision helpers (circle vs rect / circle), shared by engine and render ----

export function circleHitsRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = Math.max(rx, Math.min(cx, rx + rw));
  const ny = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

export function circleHitsCircle(cx, cy, r, ox, oy, or) {
  const dx = cx - ox;
  const dy = cy - oy;
  const sum = r + or;
  return dx * dx + dy * dy < sum * sum;
}
