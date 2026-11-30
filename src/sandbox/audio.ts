// Procedural Web Audio SFX for the KLOSOP element sandbox.
// AudioContext is NEVER created until unlock() is called on a user pointerdown/keydown.

const STORAGE_KEY = 'klosop_sound';
const MASTER_GAIN = 0.38;
const MAX_VOICES = 12;

function readInitialSound(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export class SandboxAudio {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled: boolean = readInitialSound();
  private activeVoices = 0;

  private lastCrack = 0;
  private lastZap = 0;
  private lastHiss = 0;
  private lastDraw = 0;

  private readonly onGlobalSound = (e: Event) => {
    const detail = (e as CustomEvent<{ on?: boolean }>).detail;
    if (detail && typeof detail.on === 'boolean') {
      this.setEnabled(detail.on);
    }
  };

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('klosop:sound', this.onGlobalSound);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(on ? 1 : 0, now, 0.015);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        const ctx = new AudioCtx();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.knee.value = 16;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.1;

        const master = ctx.createGain();
        master.gain.value = MASTER_GAIN;

        const sfx = ctx.createGain();
        sfx.gain.value = this.enabled ? 1 : 0;

        sfx.connect(compressor);
        compressor.connect(master);
        master.connect(ctx.destination);

        const bufLen = ctx.sampleRate;
        const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          data[i] = Math.random() * 2 - 1;
        }

        this.ctx = ctx;
        this.sfxGain = sfx;
        this.noiseBuf = buf;
      } catch {
        return;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('klosop:sound', this.onGlobalSound);
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.sfxGain = null;
      this.noiseBuf = null;
    }
  }

  private ready(): boolean {
    return !!(
      this.ctx &&
      this.sfxGain &&
      this.enabled &&
      this.ctx.state === 'running' &&
      this.activeVoices < MAX_VOICES
    );
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    vol: number,
    q = 1
  ): void {
    if (!this.ready() || !this.ctx || !this.sfxGain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    this.activeVoices++;
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    src.start(now, Math.random() * 0.5);
    src.stop(now + duration + 0.015);
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    vol: number
  ): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);

    this.activeVoices++;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  public playFireCrackle(intensity: number): void {
    const now = performance.now();
    if (now - this.lastCrack < 95) return;
    this.lastCrack = now;
    const vol = Math.min(0.24, 0.08 + intensity * 0.03);
    const freq = 900 + Math.random() * 900;
    this.playNoise(0.055, 'bandpass', freq, freq * 0.45, vol, 1.8);
  }

  public playZap(): void {
    const now = performance.now();
    if (now - this.lastZap < 85) return;
    this.lastZap = now;
    this.playTone('sawtooth', 1200 + Math.random() * 500, 180, 0.09, 0.22);
    this.playNoise(0.11, 'bandpass', 2600, 600, 0.26, 0.9);
  }

  public playSteamHiss(): void {
    const now = performance.now();
    if (now - this.lastHiss < 120) return;
    this.lastHiss = now;
    this.playNoise(0.14, 'highpass', 2400, 1400, 0.18, 0.7);
  }

  public playDrawFoley(toolId: string): void {
    const now = performance.now();
    if (now - this.lastDraw < 70) return;
    this.lastDraw = now;

    if (toolId === 'sand' || toolId === 'seed' || toolId === 'grounds') {
      const f = toolId === 'grounds' ? 1400 : 1800;
      this.playNoise(0.04, 'bandpass', f + Math.random() * 400, f * 0.65, 0.11, 1.5);
    } else if (toolId === 'water' || toolId === 'hot_water' || toolId === 'milk') {
      const base = toolId === 'milk' ? 320 : toolId === 'hot_water' ? 520 : 420;
      this.playTone('sine', base + Math.random() * 200, base + 220 + Math.random() * 140, 0.045, 0.10);
    } else if (toolId === 'fire') {
      this.playNoise(0.06, 'lowpass', 720, 260, 0.14, 1.1);
    } else if (toolId === 'lightning') {
      this.playZap();
    } else if (toolId === 'ice') {
      this.playTone('triangle', 1400 + Math.random() * 400, 960, 0.035, 0.10);
    } else if (toolId === 'wood' || toolId === 'metal' || toolId === 'filter') {
      const f = toolId === 'metal' ? 640 : toolId === 'filter' ? 920 : 240;
      this.playTone('triangle', f + Math.random() * 40, f * 0.7, 0.03, 0.11);
    } else if (toolId === 'eraser') {
      this.playNoise(0.035, 'lowpass', 420, 160, 0.09, 1.0);
    }
  }

  public playKeycap(): void {
    // Crisp tactile mechanical switch click
    this.playTone('triangle', 760, 210, 0.022, 0.16);
    this.playNoise(0.016, 'highpass', 2200, 1200, 0.10, 1.0);
  }

  public playReset(): void {
    this.playTone('triangle', 340, 520, 0.07, 0.15);
    this.playTone('square', 520, 680, 0.06, 0.08);
  }
}
