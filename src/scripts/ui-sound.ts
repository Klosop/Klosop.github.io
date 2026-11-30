// UI sounds, set by the fire selector in the header:
//   SAFE ('off')  — silent
//   SEMI ('semi') — a click when you press something
//   AUTO ('on')   — clicks plus soft ticks on hover (default)
// The mode is stored in localStorage 'klosop_sound' and broadcast as window
// 'klosop:sound' { on, mode } so the sandbox, shifter and gun parts follow it.
// Browsers only allow audio after a gesture, so the AudioContext starts on the first one.

export type SoundMode = 'off' | 'semi' | 'on';
const MODES: SoundMode[] = ['off', 'semi', 'on'];
const KEY = 'klosop_sound';

let mode: SoundMode = 'on';
try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'off' || saved === 'semi' || saved === 'on') mode = saved;
} catch { /* storage blocked */ }

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;
let lastTick = 0;

function ensure(): AudioContext | null {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  out = ctx.createGain();
  out.gain.value = 0.5;
  out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  return ctx;
}

/** A short filtered noise burst + a pitched blip: reads as a switch or keycap. */
function click(pitch: number, level: number, length = 0.035, force = false) {
  if ((mode === 'off' && !force) || !ctx || !out || !noise || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = pitch * 4; bp.Q.value = 2.5;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(bp).connect(g).connect(out);
  src.start(t); src.stop(t + length + 0.01);

  const osc = ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(pitch, t);
  osc.frequency.exponentialRampToValueAtTime(pitch * 0.6, t + length);
  const og = ctx.createGain();
  og.gain.setValueAtTime(level * 0.18, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(og).connect(out);
  osc.start(t); osc.stop(t + length + 0.01);
}

/** The selector's detent: a heavier two-stage click, played even when switching to SAFE. */
function detent() {
  click(700, 0.4, 0.03, true);
  setTimeout(() => click(1500, 0.25, 0.02, true), 28);
}

const INTERACTIVE = 'a, button, .key, .bay, .row, [role="button"]';
const LABEL: Record<SoundMode, string> = { off: 'Safe: sound off', semi: 'Semi: click sounds', on: 'Auto: clicks and hover ticks' };

function setMode(next: SoundMode) {
  mode = next;
  try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('klosop:sound', { detail: { on: mode !== 'off', mode } }));
  render();
}

function render() {
  document.querySelectorAll<HTMLElement>('[data-selector]').forEach((sel) => {
    sel.dataset.mode = mode;
    sel.querySelectorAll<HTMLButtonElement>('[data-sound-mode]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.soundMode === mode));
      b.tabIndex = b.dataset.soundMode === mode ? 0 : -1;
    });
    const status = sel.querySelector('[data-selector-status]');
    if (status) status.textContent = LABEL[mode];
  });
}

export function initUiSound() {
  render();
  const wake = () => ensure();
  window.addEventListener('pointerdown', wake, { capture: true });
  window.addEventListener('keydown', wake, { capture: true });

  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element | null)?.closest(INTERACTIVE);
    if (!el || el.closest('[data-selector]')) return;
    ensure();
    if (mode !== 'off') click(el.matches('.key, button') ? 1400 : 1100, 0.35);
  });
  document.addEventListener('pointerover', (e) => {
    if (mode !== 'on') return;
    const el = (e.target as Element | null)?.closest(INTERACTIVE);
    const from = (e.relatedTarget as Element | null)?.closest(INTERACTIVE);
    if (!el || el === from) return;
    const now = performance.now();
    if (now - lastTick < 45) return;
    lastTick = now;
    click(2600, 0.08, 0.018);
  });

  // Fire selector: click a position, click the lever to cycle, or arrow keys (radio group).
  document.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    const pos = t?.closest<HTMLButtonElement>('[data-sound-mode]');
    const lever = t?.closest('[data-selector-lever]');
    if (!pos && !lever) return;
    ensure();
    const next = pos ? (pos.dataset.soundMode as SoundMode) : MODES[(MODES.indexOf(mode) + 1) % MODES.length];
    if (next === mode) return;
    detent();
    setMode(next);
  });
  document.addEventListener('keydown', (e) => {
    const pos = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-sound-mode]');
    if (!pos) return;
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    ensure();
    const next = MODES[(MODES.indexOf(mode) + dir + MODES.length) % MODES.length];
    detent();
    setMode(next);
    pos.closest('[data-selector]')?.querySelector<HTMLButtonElement>(`[data-sound-mode="${next}"]`)?.focus();
  });
}

/** Mechanism sounds for site toys (revolver etc.); silent on SAFE. */
export const sfx = {
  ratchet: () => { ensure(); click(1900, 0.12, 0.014); },
  lock: () => { ensure(); click(800, 0.32, 0.03); setTimeout(() => click(1600, 0.18, 0.02), 24); },
};
