// Procedural Web Audio SFX for the KLOSOP element sandbox.
// AudioContext is NEVER created until unlock() is called on a user pointerdown/keydown.
// Respects localStorage 'klosop_sound' ('off' | 'semi' | 'on') and window CustomEvent 'klosop:sound'.

const STORAGE_KEY = 'klosop_sound';
const MASTER_GAIN = 0.40;
const MAX_VOICES = 14;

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
  private lastBoom = 0;
  private lastPop = 0;
  private lastSizzle = 0;

  private readonly onGlobalSound = (e: Event) => {
    const detail = (e as CustomEvent<{ on?: boolean; mode?: string }>).detail;
    if (!detail) return;
    if (detail.mode === 'off' || detail.on === false) {
      this.setEnabled(false);
    } else if (detail.mode === 'semi' || detail.mode === 'on' || detail.on === true) {
      this.setEnabled(true);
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
        compressor.knee.value = 14;
        compressor.ratio.value = 10;
        compressor.attack.value = 0.002;
        compressor.release.value = 0.12;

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
    q = 1,
    delay = 0
  ): void {
    if (!this.ready() || !this.ctx || !this.sfxGain || !this.noiseBuf) return;
    const now = this.ctx.currentTime + delay;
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
    src.start(now, Math.random() * 0.45);
    src.stop(now + duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    vol: number,
    delay = 0
  ): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(22, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);

    this.activeVoices++;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playBoom(strength = 1): void {
    const now = performance.now();
    if (now - this.lastBoom < 90) return;
    this.lastBoom = now;
    const s = Math.max(0.5, Math.min(1.6, strength));
    // Deep low sine thump + filtered noise explosion body
    this.playTone('sine', 96 * (1 / Math.sqrt(s)), 26, 0.28 * s, Math.min(0.45, 0.34 * s));
    this.playNoise(0.36 * s, 'lowpass', 680, 95, Math.min(0.42, 0.32 * s), 0.9);
  }

  public playPowderPop(): void {
    const now = performance.now();
    if (now - this.lastPop < 55) return;
    this.lastPop = now;
    this.playNoise(0.05, 'bandpass', 1200 + Math.random() * 500, 320, 0.18, 1.3);
    this.playTone('triangle', 170 + Math.random() * 60, 58, 0.045, 0.16);
  }

  public playSizzle(): void {
    const now = performance.now();
    if (now - this.lastSizzle < 75) return;
    this.lastSizzle = now;
    this.playNoise(0.065, 'highpass', 3200 + Math.random() * 1400, 1800, 0.12, 1.1);
  }

  public playThunder(delayMs: number): void {
    const now = performance.now();
    if (now - this.lastZap < 70) return;
    this.lastZap = now;
    // Immediate electric snap
    this.playNoise(0.09, 'bandpass', 3200, 620, 0.28, 0.9, 0);
    this.playTone('sawtooth', 1400, 190, 0.08, 0.20, 0);
    // Delayed rolling thunder rumble (scaled by distance from top)
    const dSec = Math.max(0.03, Math.min(0.28, delayMs / 1000));
    this.playNoise(0.52, 'lowpass', 340, 72, 0.32, 0.8, dSec);
    this.playTone('sine', 78, 28, 0.38, 0.24, dSec);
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
    this.playTone('sawtooth', 1200 + Math.random() * 500, 180, 0.09, 0.20);
    this.playNoise(0.10, 'bandpass', 2600, 600, 0.22, 0.9);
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

    if (toolId === 'sand' || toolId === 'seed' || toolId === 'grounds' || toolId === 'dirt' || toolId === 'gunpowder') {
      const f = toolId === 'grounds' || toolId === 'dirt' ? 1300 : toolId === 'gunpowder' ? 1600 : 1800;
      this.playNoise(0.04, 'bandpass', f + Math.random() * 400, f * 0.65, 0.11, 1.5);
    } else if (toolId === 'water' || toolId === 'hot_water' || toolId === 'milk' || toolId === 'oil' || toolId === 'nitro') {
      const base = toolId === 'oil' ? 260 : toolId === 'milk' ? 320 : toolId === 'nitro' ? 560 : toolId === 'hot_water' ? 520 : 420;
      this.playTone('sine', base + Math.random() * 180, base + 200 + Math.random() * 120, 0.045, 0.10);
    } else if (toolId === 'fire') {
      this.playNoise(0.06, 'lowpass', 720, 260, 0.14, 1.1);
    } else if (toolId === 'spark') {
      this.playZap();
    } else if (toolId === 'ice') {
      this.playTone('triangle', 1400 + Math.random() * 400, 960, 0.035, 0.10);
    } else if (toolId === 'wood' || toolId === 'metal' || toolId === 'filter' || toolId === 'stone' || toolId === 'tnt' || toolId === 'c4' || toolId === 'fuse') {
      const f = toolId === 'metal' ? 640 : toolId === 'stone' ? 190 : toolId === 'filter' ? 920 : 280;
      this.playTone('triangle', f + Math.random() * 40, f * 0.7, 0.03, 0.11);
    } else if (toolId === 'eraser') {
      this.playNoise(0.035, 'lowpass', 420, 160, 0.09, 1.0);
    }
  }

  public playKeycap(): void {
    this.playTone('triangle', 760, 210, 0.022, 0.16);
    this.playNoise(0.016, 'highpass', 2200, 1200, 0.10, 1.0);
  }

  public playReset(): void {
    this.playTone('triangle', 340, 520, 0.07, 0.15);
    this.playTone('square', 520, 680, 0.06, 0.08);
  }
}
