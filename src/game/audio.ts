import type { FoodKind } from './types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // AudioContext unavailable in restricted headless environments
    }
  }

  private getContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.02, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playEatFood(kind: FoodKind): void {
    if (kind === 'nectar') {
      this.playTone(660, 880, 0.14, 'sine', 0.09, 0);
      this.playTone(990, 1320, 0.18, 'triangle', 0.08, 0.06);
      return;
    }
    if (kind === 'bloom') {
      this.playTone(520, 740, 0.12, 'triangle', 0.07, 0);
      return;
    }
    this.playTone(620 + Math.random() * 140, 880, 0.08, 'sine', 0.045, 0);
  }

  public playEatCreature(preyLevel: number): void {
    const base = Math.max(160, 380 - preyLevel * 28);
    this.playTone(base, base * 1.45, 0.16, 'sine', 0.11, 0);
    this.playTone(base * 0.55, base * 0.35, 0.18, 'triangle', 0.09, 0.02);
  }

  public playDash(): void {
    this.playTone(280, 760, 0.18, 'sine', 0.075, 0);
    this.playTone(440, 190, 0.22, 'triangle', 0.05, 0.03);
  }

  public playLevelUp(level: number): void {
    const root = 392 + (level - 1) * 32;
    this.playTone(root, root, 0.18, 'triangle', 0.09, 0);
    this.playTone(root * 1.25, root * 1.25, 0.2, 'triangle', 0.09, 0.07);
    this.playTone(root * 1.5, root * 1.5, 0.24, 'sine', 0.1, 0.14);
    this.playTone(root * 2, root * 2.02, 0.34, 'sine', 0.085, 0.21);
  }

  public playFoodWave(): void {
    this.playTone(523.25, 523.25, 0.28, 'sine', 0.06, 0);
    this.playTone(659.25, 659.25, 0.3, 'sine', 0.055, 0.08);
    this.playTone(783.99, 783.99, 0.35, 'triangle', 0.055, 0.16);
  }

  public playPause(paused: boolean): void {
    if (paused) {
      this.playTone(480, 320, 0.12, 'sine', 0.06, 0);
    } else {
      this.playTone(340, 540, 0.12, 'sine', 0.06, 0);
    }
  }

  public playGameOver(): void {
    this.playTone(360, 180, 0.35, 'triangle', 0.1, 0);
    this.playTone(240, 110, 0.48, 'sine', 0.09, 0.16);
  }
}
