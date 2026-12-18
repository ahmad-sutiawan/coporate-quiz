"use client";

/**
 * Corporate Lux Web Audio Engine for BPS QUIZ Stage View.
 * Includes a full 2-minute (120-second) cinematic award-ceremony backsound
 * (strings pad, triumphant brass/bell arpeggio, timpani pulse, crisp gala groove)
 * with smooth 3-second fade-out and optional custom `/audio/podium.mp3` override.
 */
class CorporateSoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  // 2-minute podium backsound state
  private podiumMasterGain: GainNode | null = null;
  private podiumStepTimer: ReturnType<typeof setInterval> | null = null;
  private podiumStopTimer: ReturnType<typeof setTimeout> | null = null;
  private customAudio: HTMLAudioElement | null = null;
  private armedAudio: HTMLAudioElement | null = null;
  private quizBgmAudio: HTMLAudioElement | null = null;
  private armedQuizBgm: HTMLAudioElement | null = null;
  private isPodiumPlaying = false;
  public audioArmed = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private getContext(): AudioContext | null {
    if (this.muted) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  public isAudioBlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === "suspended");
  }

  public async unlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    return ctx.state === "running";
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.podiumMasterGain && this.ctx) {
      this.podiumMasterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.08);
    }
    if (this.customAudio) {
      this.customAudio.muted = muted;
    }
    if (this.quizBgmAudio) {
      this.quizBgmAudio.muted = muted;
    }
    if (this.armedQuizBgm) {
      this.armedQuizBgm.muted = muted;
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.08,
    delay = 0,
    destination?: AudioNode
  ) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(destination ?? ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  /**
   * 1-click Stage Audio Pre-Arming (call inside a user click in Lobby):
   * Silently warms up both AudioContext and the reusable HTMLAudioElement("/audio/podium.mp3")
   * so that 10 minutes later when Countdown 10->1 & Podium arrive automatically,
   * Chrome/Safari 100% permit autoplay without user intervention.
   */
  public async armStageAudio(): Promise<boolean> {
    await this.unlock();
    if (typeof window === "undefined") return false;
    try {
      if (!this.armedAudio) {
        const audio = new Audio("/audio/podium.mp3");
        audio.preload = "auto";
        audio.loop = false;
        this.armedAudio = audio;
      }
      if (!this.armedQuizBgm) {
        const bgm = new Audio("/audio/quiz-bgm.mp3");
        bgm.preload = "auto";
        bgm.loop = true;
        this.armedQuizBgm = bgm;
      }
      this.armedAudio.muted = true;
      this.armedAudio.volume = 0;
      await this.armedAudio.play();
      this.armedAudio.pause();
      this.armedAudio.currentTime = 0;
      this.armedAudio.muted = this.muted;
      this.armedAudio.volume = 0.85;

      try {
        this.armedQuizBgm.muted = true;
        this.armedQuizBgm.volume = 0;
        await this.armedQuizBgm.play();
        this.armedQuizBgm.pause();
        this.armedQuizBgm.currentTime = 0;
        this.armedQuizBgm.muted = this.muted;
        this.armedQuizBgm.volume = 0.65;
      } catch {
        // Fallback if second audio arm is deferred
      }

      this.audioArmed = true;
      // Subtle confirmation chime
      this.playTone(587.33, 0.14, "sine", 0.06, 0);
      this.playTone(880, 0.2, "sine", 0.06, 0.09);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Dramatic 10 -> 1 countdown tension sound FX:
   * - 10..4: Deep cinematic timpani sub-drop + precision metallic tick
   * - 3..1 : Escalating pitch tension pulse + orchestral riser shimmer
   */
  public countdownBeat(secRemaining: number) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isFinalThree = secRemaining <= 3;

    // 1. Deep cinematic sub-bass timpani thump
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(isFinalThree ? 96 : 74, now);
    subOsc.frequency.exponentialRampToValueAtTime(36, now + 0.32);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.exponentialRampToValueAtTime(isFinalThree ? 0.32 : 0.22, now + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    subOsc.connect(subGain);
    subGain.connect(ctx.destination);
    subOsc.start(now);
    subOsc.stop(now + 0.45);

    // 2. Escalating brass/clock ping
    const pingFreq =
      secRemaining === 1
        ? 1174.66
        : secRemaining === 2
          ? 987.77
          : secRemaining === 3
            ? 880.0
            : 587.33 + (10 - secRemaining) * 28;
    this.playTone(pingFreq, isFinalThree ? 0.42 : 0.16, isFinalThree ? "triangle" : "sine", isFinalThree ? 0.15 : 0.08, 0);

    // 3. Dramatic harmonic riser chord on final 3 seconds
    if (isFinalThree) {
      this.playTone(pingFreq * 0.5, 0.55, "sawtooth", 0.055, 0.03);
      this.playTone(pingFreq * 1.25, 0.45, "sine", 0.07, 0.08);
    }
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

  /**
   * Crisp mechanical wooden/metallic peg click as the Spinning Wheel needle
   * crosses each segment boundary. Pitch & loudness subtly respond to wheel speed.
   */
  public wheelTick(speedRatio = 0.5) {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, speedRatio));

    // Crisp transient click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    const startFreq = 720 + clamped * 520;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.032);

    const peakVol = 0.075 + clamped * 0.06;
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.exponentialRampToValueAtTime(peakVol, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /**
   * Celebratory winning fanfare + shimmering gala chord + soft applause noise burst
   * when the Spinning Wheel lands on a prize.
   */
  public wheelWin() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Triumphant brassy arpeggio (C5 -> E5 -> G5 -> C6 -> E6 -> G6)
    const arp = [
      { f: 523.25, d: 0.0, dur: 0.35, v: 0.11 },
      { f: 659.25, d: 0.09, dur: 0.35, v: 0.11 },
      { f: 783.99, d: 0.18, dur: 0.4, v: 0.12 },
      { f: 1046.5, d: 0.28, dur: 0.85, v: 0.14 },
      { f: 1318.51, d: 0.36, dur: 0.85, v: 0.1 },
      { f: 1567.98, d: 0.44, dur: 1.0, v: 0.09 },
    ];
    arp.forEach((n) => {
      this.playTone(n.f, n.dur, "triangle", n.v, n.d);
      this.playTone(n.f * 0.5, n.dur * 0.9, "sine", n.v * 0.6, n.d);
    });

    // 2. Warm celebratory chord swell
    [261.63, 329.63, 392.0, 523.25].forEach((freq) => {
      this.playTone(freq, 1.4, "sine", 0.055, 0.28);
    });

    // 3. Soft filtered applause / shimmer burst (1.4s)
    try {
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.4);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.45;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1400, now + 0.22);
      filter.Q.setValueAtTime(0.8, now + 0.22);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now + 0.22);
      nGain.gain.linearRampToValueAtTime(0.065, now + 0.45);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now + 0.22);
      noise.stop(now + 1.65);
    } catch {
      // Ignore if noise buffer creation fails
    }
  }

  /**
   * Plays `/audio/podium.mp3` synchronously (preserving browser user-gesture token!)
   * for 2 minutes (120s). Falls back to Web Audio synthesizer only if MP3 fails to load.
   */
  public async startPodiumBacksound(
    durationSec = 120,
    onEnded?: () => void
  ): Promise<{ started: boolean; blocked: boolean }> {
    this.stopPodiumBacksound();

    if (typeof window !== "undefined") {
      // Reuse the pre-armed HTMLAudioElement if available (guarantees autoplay in Chrome/Safari!)
      const audio = this.armedAudio ?? new Audio("/audio/podium.mp3");
      audio.preload = "auto";
      audio.loop = false;
      audio.currentTime = 0;
      audio.volume = 0.85;
      audio.muted = this.muted;
      this.customAudio = audio;

      try {
        // Call play() SYNCHRONOUSLY before any await so Chrome/Safari accepts user gestures!
        await audio.play();
        this.isPodiumPlaying = true;
        audio.onended = () => {
          this.stopPodiumBacksound();
          onEnded?.();
        };
        this.podiumStopTimer = setTimeout(() => {
          this.stopPodiumBacksound();
          onEnded?.();
        }, durationSec * 1000);
        return { started: true, blocked: false };
      } catch (err) {
        const name = (err as DOMException)?.name;
        if (name === "NotAllowedError") {
          // Blocked by browser autoplay policy — caller will show click-to-play CTA
          this.customAudio = null;
          return { started: false, blocked: true };
        }
        // Only fall back to synth if the MP3 file itself failed to load
        this.customAudio = null;
      }
    }

    const ctx = this.ensureContext();
    if (!ctx) return { started: false, blocked: false };

    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // Still blocked by autoplay policy
      }
    }
    if (ctx.state !== "running") {
      return { started: false, blocked: true };
    }

    this.isPodiumPlaying = true;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.42, ctx.currentTime + 1.2);
    master.connect(ctx.destination);
    this.podiumMasterGain = master;

    // Warm lowpass filter for orchestral strings pad
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.setValueAtTime(1400, ctx.currentTime);
    padFilter.connect(master);

    // Heroic corporate gala chord progression (C - G - Am - F - C - G - F - G)
    const chords = [
      { bass: 130.81, pad: [261.63, 329.63, 392.0], arp: [523.25, 659.25, 783.99, 1046.5] }, // C
      { bass: 98.0, pad: [246.94, 293.66, 392.0], arp: [493.88, 587.33, 783.99, 987.77] }, // G
      { bass: 110.0, pad: [220.0, 261.63, 329.63], arp: [440.0, 523.25, 659.25, 880.0] }, // Am
      { bass: 87.31, pad: [220.0, 261.63, 349.23], arp: [440.0, 523.25, 698.46, 880.0] }, // F
      { bass: 130.81, pad: [261.63, 329.63, 392.0], arp: [523.25, 783.99, 659.25, 1046.5] }, // C
      { bass: 146.83, pad: [293.66, 369.99, 440.0], arp: [587.33, 739.99, 880.0, 1174.66] }, // D
      { bass: 87.31, pad: [261.63, 349.23, 440.0], arp: [523.25, 698.46, 880.0, 1046.5] }, // F
      { bass: 98.0, pad: [246.94, 392.0, 493.88], arp: [587.33, 783.99, 987.77, 1174.66] }, // G
    ];

    // 116 BPM -> eighth-note step = ~258ms
    const stepMs = 258;
    let step = 0;

    const playStep = () => {
      if (!this.isPodiumPlaying || !this.ctx || !this.podiumMasterGain) return;
      const now = this.ctx.currentTime;
      const bar = Math.floor(step / 8) % chords.length;
      const beatInBar = step % 8;
      const chord = chords[bar];

      // 1. Lush warm strings chord on beat 0 of every bar
      if (beatInBar === 0) {
        chord.pad.forEach((freq) => {
          const osc = this.ctx!.createOscillator();
          const g = this.ctx!.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(0.055, now + 0.35);
          g.gain.linearRampToValueAtTime(0.038, now + 1.6);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 2.15);
          osc.connect(g);
          g.connect(padFilter);
          osc.start(now);
          osc.stop(now + 2.2);
        });
      }

      // 2. Heroic bass + timpani pulse on beats 0, 3, 4, 6
      if (beatInBar === 0 || beatInBar === 3 || beatInBar === 4 || beatInBar === 6) {
        const bassOsc = this.ctx.createOscillator();
        const bassGain = this.ctx.createGain();
        bassOsc.type = "triangle";
        bassOsc.frequency.setValueAtTime(chord.bass, now);
        bassGain.gain.setValueAtTime(0.0001, now);
        bassGain.gain.exponentialRampToValueAtTime(beatInBar === 0 ? 0.24 : 0.15, now + 0.018);
        bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
        bassOsc.connect(bassGain);
        bassGain.connect(master);
        bassOsc.start(now);
        bassOsc.stop(now + 0.36);
      }

      // 3. Sparkling corporate bell / brass celebration arpeggio
      const arpFreq = chord.arp[beatInBar % chord.arp.length];
      if (beatInBar % 2 === 0 || beatInBar === 7) {
        const arpOsc = this.ctx.createOscillator();
        const arpGain = this.ctx.createGain();
        arpOsc.type = "triangle";
        arpOsc.frequency.setValueAtTime(arpFreq, now);
        arpGain.gain.setValueAtTime(0.0001, now);
        arpGain.gain.exponentialRampToValueAtTime(beatInBar === 0 ? 0.11 : 0.075, now + 0.015);
        arpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        arpOsc.connect(arpGain);
        arpGain.connect(master);
        arpOsc.start(now);
        arpOsc.stop(now + 0.45);
      }

      // 4. Uplifting brass fanfare accent on bar 0 & bar 4 climax
      if ((bar === 0 || bar === 4) && (beatInBar === 0 || beatInBar === 2 || beatInBar === 4)) {
        const fanfareNote = chord.arp[beatInBar === 0 ? 0 : beatInBar === 2 ? 2 : 3];
        const hornOsc = this.ctx.createOscillator();
        const hornGain = this.ctx.createGain();
        hornOsc.type = "sine";
        hornOsc.frequency.setValueAtTime(fanfareNote, now);
        hornGain.gain.setValueAtTime(0.0001, now);
        hornGain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
        hornGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
        hornOsc.connect(hornGain);
        hornGain.connect(master);
        hornOsc.start(now);
        hornOsc.stop(now + 0.58);
      }

      step++;
    };

    playStep();
    this.podiumStepTimer = setInterval(playStep, stepMs);

    // Smooth 3-second fade out before stopping at exactly durationSec (120s)
    const fadeStartMs = Math.max(1000, (durationSec - 3) * 1000);
    setTimeout(() => {
      if (this.isPodiumPlaying && this.podiumMasterGain && this.ctx) {
        this.podiumMasterGain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 2.9);
      }
    }, fadeStartMs);

    this.podiumStopTimer = setTimeout(() => {
      this.stopPodiumBacksound();
      onEnded?.();
    }, durationSec * 1000);

    return { started: true, blocked: false };
  }

  /**
   * Autoplays looping Trivia Quiz BGM (`/audio/quiz-bgm.mp3`) on Stage
   * as soon as the Host clicks "Mulai Kuis Sekarang" (QUESTION phase).
   */
  public async startQuizBgm(): Promise<{ started: boolean; blocked: boolean }> {
    if (typeof window === "undefined") return { started: false, blocked: false };
    this.stopPodiumBacksound();
    try {
      const audio = this.armedQuizBgm ?? this.quizBgmAudio ?? new Audio("/audio/quiz-bgm.mp3");
      audio.loop = true;
      audio.volume = 0.65;
      audio.muted = this.muted;
      audio.currentTime = 0;
      this.quizBgmAudio = audio;
      await audio.play();
      return { started: true, blocked: false };
    } catch {
      return { started: false, blocked: true };
    }
  }

  public stopQuizBgm() {
    if (this.quizBgmAudio) {
      this.quizBgmAudio.pause();
      this.quizBgmAudio.currentTime = 0;
      if (this.quizBgmAudio !== this.armedQuizBgm) {
        this.quizBgmAudio = null;
      }
    }
  }

  public stopPodiumBacksound() {
    this.isPodiumPlaying = false;
    if (this.podiumStepTimer) {
      clearInterval(this.podiumStepTimer);
      this.podiumStepTimer = null;
    }
    if (this.podiumStopTimer) {
      clearTimeout(this.podiumStopTimer);
      this.podiumStopTimer = null;
    }
    if (this.podiumMasterGain) {
      try {
        this.podiumMasterGain.disconnect();
      } catch {
        // Ignore
      }
      this.podiumMasterGain = null;
    }
    if (this.customAudio) {
      this.customAudio.pause();
      this.customAudio.currentTime = 0;
      if (this.customAudio !== this.armedAudio) {
        this.customAudio = null;
      }
    }
  }
}

export const soundEngine = new CorporateSoundEngine();
