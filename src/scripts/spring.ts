// Tiny physics helpers for the site's mechanisms (magazine, slide, bolt).
// Time-based (dt in seconds) so motion is the same at 60 Hz and 144 Hz.

export class Spring {
  x: number;
  v = 0;
  target: number;
  constructor(x = 0, public k = 380, public c = 26) { this.x = x; this.target = x; }
  /** Semi-implicit Euler with a damped spring toward `target`. */
  step(dt: number) {
    const a = this.k * (this.target - this.x) - this.c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
  get resting() { return Math.abs(this.target - this.x) < 0.05 && Math.abs(this.v) < 0.5; }
  snap(x: number) { this.x = this.target = x; this.v = 0; }
}

/** Runs `tick(dt)` every animation frame until it returns false. One loop per owner. */
export function loop(tick: (dt: number) => boolean) {
  let last = performance.now();
  let raf = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (tick(dt)) raf = requestAnimationFrame(frame);
    else raf = 0;
  };
  return {
    start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    get running() { return raf !== 0; },
  };
}

/** Screen px → SVG user units for an <svg> with a viewBox (uniform scale). */
export function unitsPerPx(svg: SVGSVGElement) {
  const vb = svg.viewBox.baseVal;
  const r = svg.getBoundingClientRect();
  return vb && r.width ? vb.width / r.width : 1;
}

/** Rubber band past a limit, like iOS overscroll: resistance grows with distance. */
export function rubber(x: number, min: number, max: number, give = 10) {
  if (x < min) return min - give * (1 - Math.exp((x - min) / give));
  if (x > max) return max + give * (1 - Math.exp((max - x) / give));
  return x;
}

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
