"use client";

/**
 * Zero-asset Web Audio API synthesizer for Corporate Lux Stage View.
 * Produces refined, non-intrusive acoustic cues without downloading MP3 files.
 */
class CorporateSoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(freq: number, duration: number, type: OscillatorType = "sine", volume = 0.08, delay = 0) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  tick(urgent = false) {
    this.playTone(urgent ? 880 : 620, 0.08, "triangle", urgent ? 0.09 : 0.045);
  }

  questionStart() {
    this.playTone(523.25, 0.18, "sine", 0.07, 0);
    this.playTone(659.25, 0.22, "sine", 0.07, 0.1);
  }

  reveal() {
    this.playTone(440, 0.18, "triangle", 0.07, 0);
    this.playTone(554.37, 0.2, "triangle", 0.07, 0.09);
    this.playTone(659.25, 0.35, "sine", 0.08, 0.18);
  }

  podiumFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.45, "triangle", 0.09, idx * 0.12);
    });
  }
}

export const soundEngine = new CorporateSoundEngine();
