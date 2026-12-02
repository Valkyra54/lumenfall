// Input for LUMEN FALL: keyboard, mouse and touch, normalised to one frame's intent.
// A pulse pressed up to PULSE_INPUT_BUFFER seconds before the cooldown ends is held
// and fires the moment it is ready, so the controls feel instant even when the
// cooldown is not. Movement is applied in the same frame it is read.
import { CONFIG } from './config.js';

export class Input {
  // canvas: the game canvas. toLogicalX: maps a client x to the logical
  // 960-wide box (the canvas is letterboxed, so the mapping is not 1:1).
  constructor(canvas, toLogicalX) {
    this.canvas = canvas;
    this.toLogicalX = toLogicalX || ((clientX) => {
      const rect = canvas.getBoundingClientRect();
      return ((clientX - rect.left) / rect.width) * CONFIG.VIEW_W;
    });
    this.left = false;
    this.right = false;
    this.mouseX = null; // canvas x the pointer wants the player to steer toward
    this.pulseQueuedAt = -Infinity; // time of the last pulse press
    this.pulsePressed = false; // edge: consumed once by the engine
    this.restartPressed = false; // edge: R / click on the game-over screen
    this.shieldPressed = false; // edge: S / click on the shield button
    this.mutePressed = false; // edge: M
    this.pausePressed = false; // edge: P / Esc freezes or resumes the fall
    this.anyGesture = false; // first gesture unlocks audio
    this.time = 0;
    this._bind(canvas);
  }

  _bind(canvas) {
    const press = (e) => {
      this.anyGesture = true;
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'ArrowDown') {
        this.pulseQueuedAt = this.time;
        this.pulsePressed = true;
        e.preventDefault();
      }
      if (e.code === 'KeyR') this.restartPressed = true;
      if (e.code === 'KeyP' || e.code === 'Escape') this.pausePressed = true;
      if (e.code === 'KeyS' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.shieldPressed = true;
      }
      if (e.code === 'KeyM') this.mutePressed = true;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.right = true;
    };
    const release = (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.right = false;
    };
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', release);

    const toLocalX = (clientX) => this.toLogicalX(clientX);
    canvas.addEventListener('pointermove', (e) => {
      this.mouseX = toLocalX(e.clientX);
    });
    canvas.addEventListener('pointerdown', (e) => {
      this.anyGesture = true;
      this.mouseX = toLocalX(e.clientX);
      this.pulseQueuedAt = this.time;
      this.pulsePressed = true;
      this.restartPressed = true;
    });
    canvas.addEventListener('pointerup', () => {
      this.mouseX = null;
    });
    canvas.addEventListener('pointerleave', () => {
      this.mouseX = null;
    });
    // Touch never scrolls the page while playing.
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }

  // Advance the input clock; the engine calls this once per frame.
  tick(dt) {
    this.time += dt;
  }

  // Steering: -1 (left), 0, +1 (right). Pointer steering wins when the pointer
  // is far from the player; keys win when held.
  steer(playerX) {
    if (this.left && !this.right) return -1;
    if (this.right && !this.left) return 1;
    if (this.mouseX !== null) {
      const dx = this.mouseX - playerX;
      if (Math.abs(dx) > 14) return Math.sign(dx);
    }
    return 0;
  }

  // True while a pulse press is still inside its buffer window. The engine
  // pairs this with the cooldown: a press just before the cooldown ends fires
  // the moment the cooldown does.
  pulseBuffered() {
    return this.time - this.pulseQueuedAt <= CONFIG.PULSE_INPUT_BUFFER;
  }

  consumePulse() {
    this.pulsePressed = false;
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
}
