// Shared lazy procedural Web Audio engine for Field Manual mechanical interactions.
// Respects localStorage 'klosop_sound' ('off' | 'semi' | 'on', default 'on')
// and window CustomEvent 'klosop:sound' { detail: { on?: boolean, mode?: string } }.

const STORAGE_KEY = 'klosop_sound';

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

class MechAudio {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled: boolean = readEnabled();
  private listening = false;

  private readonly onSoundEvent = (e: Event) => {
    const detail = (e as CustomEvent<{ on?: boolean; mode?: string }>).detail;
    if (!detail) return;
    if (detail.mode === 'off' || detail.on === false) {
      this.enabled = false;
    } else if (detail.mode === 'semi' || detail.mode === 'on' || detail.on === true) {
      this.enabled = true;
    }
    if (this.ctx && this.gain) {
      this.gain.gain.setTargetAtTime(this.enabled ? 1 : 0, this.ctx.currentTime, 0.015);
    }
  };

  private ensureListener(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    window.addEventListener('klosop:sound', this.onSoundEvent);
  }

  public unlock(): void {
    this.ensureListener();
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;

        const master = ctx.createGain();
        master.gain.value = 0.36;

        const gain = ctx.createGain();
        gain.gain.value = this.enabled ? 1 : 0;

        gain.connect(comp);
        comp.connect(master);
        master.connect(ctx.destination);

        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        this.ctx = ctx;
        this.gain = gain;
        this.noiseBuf = buf;
      } catch {
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private ready(): boolean {
    return !!(this.ctx && this.gain && this.enabled && this.ctx.state === 'running');
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0
  ): void {
    if (!this.ready() || !this.ctx || !this.gain) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(25, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.004, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.gain);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  private noise(
    dur: number,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    vol: number,
    delay = 0,
    q = 1.4
  ): void {
    if (!this.ready() || !this.ctx || !this.gain || !this.noiseBuf) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(Math.max(40, f0), t);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    flt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.gain);
    src.start(t, Math.random() * 0.4);
    src.stop(t + dur + 0.015);
  }

  public playMagSeat(): void {
    // Magwell slide + crisp mag-catch click
    this.noise(0.045, 'bandpass', 900, 1600, 0.18, 0, 1.8);
    this.tone('triangle', 150, 62, 0.055, 0.42, 0.025);
    this.tone('square', 1240, 480, 0.024, 0.22, 0.032);
  }

  public playMagDrop(): void {
    this.tone('square', 820, 320, 0.02, 0.18, 0);
    this.noise(0.06, 'bandpass', 1200, 520, 0.16, 0.02, 1.5);
  }

  public playSlideBack(): void {
    this.noise(0.065, 'bandpass', 1400, 2600, 0.24, 0, 1.6);
    this.tone('triangle', 320, 180, 0.045, 0.26, 0.04);
  }

  public playSlideForward(): void {
    // Crisp recoil spring snap-forward clack
    this.noise(0.045, 'bandpass', 2400, 900, 0.28, 0, 1.3);
    this.tone('triangle', 140, 48, 0.07, 0.50, 0.012);
    this.tone('square', 780, 240, 0.035, 0.24, 0.018);
  }

  public playCasingTinkle(): void {
    // Tiny brass casing bouncing on a bench
    this.tone('sine', 4420, 4360, 0.045, 0.12, 0.14);
    this.tone('sine', 5280, 5190, 0.035, 0.09, 0.22);
    this.tone('sine', 4760, 4700, 0.025, 0.06, 0.29);
  }

  public playBoltLift(): void {
    this.tone('triangle', 460, 880, 0.03, 0.22, 0);
    this.noise(0.028, 'highpass', 1800, 2600, 0.16, 0.005, 1.2);
  }

  public playBoltPull(): void {
    this.noise(0.07, 'bandpass', 1500, 950, 0.22, 0, 1.8);
    this.tone('triangle', 260, 120, 0.04, 0.26, 0.05);
  }

  public playBoltPush(): void {
    this.noise(0.065, 'bandpass', 1000, 1750, 0.22, 0, 1.8);
    this.tone('triangle', 190, 310, 0.035, 0.22, 0.045);
  }

  public playBoltLock(): void {
    // Solid dual-lug lock-down clunk
    this.tone('triangle', 124, 42, 0.085, 0.52, 0);
    this.tone('square', 640, 210, 0.032, 0.24, 0.012);
    this.noise(0.035, 'bandpass', 1600, 720, 0.24, 0.005, 1.5);
  }
}

export const mechAudio = new MechAudio();
