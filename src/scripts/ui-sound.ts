// UI sounds: soft mechanical ticks on hover, a click on press. On by default; the header
// keycap mutes them and tells the sandbox (window 'klosop:sound'). Browsers only allow audio
// after a user gesture, so the AudioContext is created on the first pointerdown/keydown.

const KEY = 'klosop_sound';
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* storage blocked */ }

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
function click(pitch: number, level: number, length = 0.035) {
  if (!on || !ctx || !out || !noise || ctx.state !== 'running') return;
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

const INTERACTIVE = 'a, button, .key, .cart, [role="button"]';

function setOn(next: boolean) {
  on = next;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('klosop:sound', { detail: { on } }));
  render();
}

function render() {
  document.querySelectorAll<HTMLButtonElement>('[data-sound-toggle]').forEach((b) => {
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('.led')?.classList.toggle('on', on);
    const t = b.querySelector('[data-sound-label]');
    if (t) t.textContent = on ? 'Sound on' : 'Sound off';
  });
}

export function initUiSound() {
  render();
  const wake = () => ensure();
  window.addEventListener('pointerdown', wake, { capture: true });
  window.addEventListener('keydown', wake, { capture: true });

  document.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element | null)?.closest(INTERACTIVE);
    if (el) { ensure(); click(el.matches('.key, button') ? 1400 : 1100, 0.35); }
  });
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as Element | null)?.closest(INTERACTIVE);
    const from = (e.relatedTarget as Element | null)?.closest(INTERACTIVE);
    if (!el || el === from) return;
    const now = performance.now();
    if (now - lastTick < 45) return;
    lastTick = now;
    click(2600, 0.08, 0.018);
  });
  document.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest('[data-sound-toggle]');
    if (!b) return;
    const next = !on;
    if (next) { setOn(true); ensure(); click(1800, 0.35); } else { click(900, 0.35); setOn(false); }
  });
}
