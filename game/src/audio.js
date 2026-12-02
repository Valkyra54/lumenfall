// WebAudio bleeps for LUMEN FALL. No audio files, no network: every sound is one
// oscillator swept in frequency, built the first time the player gestures (so the
// AudioContext is allowed to start). Silent until then, and silent in shot mode.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }

  // Call from any user gesture. Safe to call repeatedly.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.16;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  // One swept tone: type, start/end frequency, seconds, optional delay.
  blip(type, from, to, seconds, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, from), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + seconds);
    gain.gain.setValueAtTime(0.9, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.02);
  }

  pulse() {
    this.blip('square', 240, 90, 0.09);
  }

  gem() {
    this.blip('sine', 880, 1320, 0.08);
  }

  kill() {
    this.blip('triangle', 520, 180, 0.1);
  }

  graze() {
    this.blip('sine', 1500, 1900, 0.05);
  }

  rush() {
    this.blip('sine', 660, 990, 0.09);
    this.blip('sine', 990, 1480, 0.09, 0.08);
  }

  hit() {
    this.blip('sawtooth', 170, 42, 0.28);
    this.blip('square', 90, 38, 0.2, 0.02);
  }

  shieldBuy() {
    this.blip('sine', 520, 780, 0.1);
    this.blip('sine', 780, 1040, 0.1, 0.09);
  }

  shieldBreak() {
    this.blip('triangle', 700, 180, 0.16);
  }

  waveUp() {
    this.blip('square', 440, 440, 0.07);
    this.blip('square', 660, 660, 0.09, 0.08);
  }

  gameOver() {
    this.blip('sawtooth', 330, 55, 0.7);
    this.blip('sawtooth', 220, 40, 0.7, 0.12);
  }
}
