// LUMEN FALL — boot and frame loop. Owns the canvas, the clock and the wiring:
// input -> engine -> render -> screen. Shot mode (?shot=cover|play|wave|gameover)
// stages one deterministic state and renders it once for the screenshot run;
// autoplay mode (?autoplay=1) lets the scripted pilot play the live game, which
// is how the playtest reaches wave 3 without a human at the keyboard.
import { CONFIG } from './config.js';
import { SoundBank } from './audio.js';
import { createEngine, startFall, update } from './engine.js';
import { Input } from './input.js';
import { render } from './render.js';
import { ScriptedInput, autopilotDecide, stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || CONFIG.SHOT_SEED) >>> 0;
const shot = params.get('shot');
const autoplay = params.get('autoplay') === '1';

// The logical box is 960x720, centred in the window with a dark margin around
// it. resize() keeps the transform and the pointer mapping in sync.
let scale = 1;
let offsetX = 0;
let offsetY = 0;
let dpr = 1;

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  canvas.width = Math.round(winW * dpr);
  canvas.height = Math.round(winH * dpr);
  canvas.style.width = `${winW}px`;
  canvas.style.height = `${winH}px`;
  scale = Math.min(winW / CONFIG.VIEW_W, winH / CONFIG.VIEW_H);
  offsetX = (winW - CONFIG.VIEW_W * scale) / 2;
  offsetY = (winH - CONFIG.VIEW_H * scale) / 2;
}

function toLogicalX(clientX) {
  const rect = canvas.getBoundingClientRect();
  return (clientX - rect.left - offsetX) / scale;
}

resize();
window.addEventListener('resize', resize);

const sounds = new SoundBank();
const unlockAudio = () => sounds.unlock();
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

const engine = createEngine(seed);
const input = autoplay
  ? new ScriptedInput(autopilotDecide)
  : new Input(canvas, toLogicalX);

// Playtest and debugging hooks: the live engine, input and sound bank.
window.__lumen = { engine, input, sounds };

// Autoplay starts the fall itself: the pilot is the input, so there is no
// key press to begin with.
if (autoplay) startFall(engine);

function drawFrame() {
  // Full-canvas dark fill first, so the letterbox margins read as part of
  // the design instead of dead space.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#020308';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
  render(ctx, engine);
}

if (shot) {
  // Screenshot mode: stage the named state, render it once, signal readiness.
  const staged = stageShot(shot, seed);
  Object.assign(engine, staged);
  drawFrame();
  window.__shotReady = true;
} else {
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (autoplay) input.step(engine);
    update(engine, input, dt, sounds);
    drawFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
