// H-Gate Gear-Shifter Navigation Engine (inspired by Clutch & Buckshot).
// Pure procedural Web Audio (lazy AudioContext), channel-constrained pointer dragging,
// clutch/grind physics, scroll sync through neutral, and full keyboard/a11y support.

export type GearId = '1' | '2' | '3' | '4' | 'R';

interface GearSpec {
  id: GearId;
  col: -1 | 0 | 1;
  row: -1 | 1;
  label: string;
  target: string; // '#main', '#about', '#work', '#contact', 'top', or URL path
}

const GEAR_COORDS: Record<GearId, { col: -1 | 0 | 1; row: -1 | 1 }> = {
  '1': { col: -1, row: -1 },
  '2': { col: -1, row: 1 },
  '3': { col: 0, row: -1 },
  '4': { col: 0, row: 1 },
  'R': { col: 1, row: 1 },
};

const STORAGE_COLLAPSED = 'klosop_shifter_collapsed';
const STORAGE_SOUND = 'klosop_sound';

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage errors
  }
}

class ShifterAudio {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled: boolean = readStorage(STORAGE_SOUND) !== 'off';

  private readonly onSoundEvent = (e: Event) => {
    const detail = (e as CustomEvent<{ on?: boolean }>).detail;
    if (detail && typeof detail.on === 'boolean') {
      this.enabled = detail.on;
      if (this.ctx && this.gain) {
        this.gain.gain.setTargetAtTime(this.enabled ? 1 : 0, this.ctx.currentTime, 0.015);
      }
    }
  };

  constructor() {
    window.addEventListener('klosop:sound', this.onSoundEvent);
  }

  public unlock(): void {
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

  public playDetent(): void {
    if (!this.ready() || !this.ctx || !this.gain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.022);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
    osc.connect(g);
    g.connect(this.gain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playClunk(): void {
    if (!this.ready() || !this.ctx || !this.gain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;

    // Low machined thud
    const body = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(118, now);
    body.frequency.exponentialRampToValueAtTime(44, now + 0.075);
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(0.55, now + 0.004);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    body.connect(bg);
    bg.connect(this.gain);
    body.start(now);
    body.stop(now + 0.095);

    // Metallic seat click
    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(520, now + 0.012);
    click.frequency.exponentialRampToValueAtTime(190, now + 0.048);
    cg.gain.setValueAtTime(0.0001, now + 0.012);
    cg.gain.linearRampToValueAtTime(0.22, now + 0.015);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    click.connect(cg);
    cg.connect(this.gain);
    click.start(now + 0.012);
    click.stop(now + 0.06);

    // Short damped mechanical snap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1400;
    flt.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    src.connect(flt);
    flt.connect(ng);
    ng.connect(this.gain);
    src.start(now);
    src.stop(now + 0.045);
  }

  public playGrind(): void {
    if (!this.ready() || !this.ctx || !this.gain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;

    // Gear-tooth sawtooth buzz (~62 Hz rattled)
    const buzz = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const bg = this.ctx.createGain();

    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(185, now);
    buzz.frequency.linearRampToValueAtTime(125, now + 0.14);

    lfo.type = 'square';
    lfo.frequency.value = 54;
    lfoGain.gain.value = 42;
    lfo.connect(lfoGain);
    lfoGain.connect(buzz.frequency);

    const buzzFlt = this.ctx.createBiquadFilter();
    buzzFlt.type = 'bandpass';
    buzzFlt.frequency.value = 780;
    buzzFlt.Q.value = 2.2;

    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(0.32, now + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    buzz.connect(buzzFlt);
    buzzFlt.connect(bg);
    bg.connect(this.gain);
    buzz.start(now);
    lfo.start(now);
    buzz.stop(now + 0.16);
    lfo.stop(now + 0.16);

    // Metallic rasp noise
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1750, now);
    flt.frequency.exponentialRampToValueAtTime(920, now + 0.14);
    flt.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.30, now + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.145);
    src.connect(flt);
    flt.connect(ng);
    ng.connect(this.gain);
    src.start(now);
    src.stop(now + 0.16);
  }

  public destroy(): void {
    window.removeEventListener('klosop:sound', this.onSoundEvent);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.gain = null;
      this.noiseBuf = null;
    }
  }
}

function resolveGears(): { isHome: boolean; gears: Record<GearId, GearSpec> } {
  const path = window.location.pathname;
  const isHome = path === '/' || path === '/index.html';
  const isProject = path.startsWith('/projects/');

  if (isProject) {
    const prevEl = document.querySelector<HTMLAnchorElement>('.pager a.prev');
    const nextEl = document.querySelector<HTMLAnchorElement>('.pager a.next');
    return {
      isHome: false,
      gears: {
        '1': { id: '1', ...GEAR_COORDS['1'], label: 'All work', target: '/#work' },
        '2': { id: '2', ...GEAR_COORDS['2'], label: prevEl ? 'Prev project' : 'All work', target: prevEl?.getAttribute('href') || '/#work' },
        '3': { id: '3', ...GEAR_COORDS['3'], label: nextEl ? 'Next project' : 'All work', target: nextEl?.getAttribute('href') || '/#work' },
        '4': { id: '4', ...GEAR_COORDS['4'], label: 'Contact', target: '/#contact' },
        'R': { id: 'R', ...GEAR_COORDS['R'], label: 'Top', target: 'top' },
      },
    };
  }

  if (isHome) {
    return {
      isHome: true,
      gears: {
        '1': { id: '1', ...GEAR_COORDS['1'], label: 'Sandbox', target: '#main' },
        '2': { id: '2', ...GEAR_COORDS['2'], label: 'About', target: '#about' },
        '3': { id: '3', ...GEAR_COORDS['3'], label: 'Work', target: '#work' },
        '4': { id: '4', ...GEAR_COORDS['4'], label: 'Contact', target: '#contact' },
        'R': { id: 'R', ...GEAR_COORDS['R'], label: 'Top', target: 'top' },
      },
    };
  }

  return {
    isHome: false,
    gears: {
      '1': { id: '1', ...GEAR_COORDS['1'], label: 'Sandbox', target: '/' },
      '2': { id: '2', ...GEAR_COORDS['2'], label: 'About', target: '/#about' },
      '3': { id: '3', ...GEAR_COORDS['3'], label: 'Work', target: '/#work' },
      '4': { id: '4', ...GEAR_COORDS['4'], label: 'Contact', target: '/#contact' },
      'R': { id: 'R', ...GEAR_COORDS['R'], label: 'Top', target: 'top' },
    },
  };
}

export function initShifter(root: HTMLElement): () => void {
  const plate = root.querySelector<HTMLElement>('[data-shifter-plate]');
  const knob = root.querySelector<HTMLElement>('[data-shifter-knob]');
  const shaft = root.querySelector<HTMLElement>('[data-shifter-shaft]');
  const readout = root.querySelector<HTMLElement>('[data-shifter-readout]');
  const badge = root.querySelector<HTMLElement>('[data-shifter-badge]');
  const clutchBtn = root.querySelector<HTMLButtonElement>('[data-shifter-clutch]');
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-shifter-toggle]');
  const gateBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-gear]'));

  if (!plate || !knob) return () => {};

  const audio = new ShifterAudio();
  const { isHome, gears } = resolveGears();

  // Populate labels & aria-labels for current route
  for (const btn of gateBtns) {
    const id = btn.dataset.gear as GearId;
    const spec = gears[id];
    if (!spec) continue;
    btn.setAttribute('aria-label', `Gear ${id}, ${spec.label}`);
    btn.setAttribute('title', `Gear ${id}: ${spec.label}`);
  }

  const prefersReducedMotion = () =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Collapsed state (persisted in localStorage; on mobile, default collapsed if never set)
  const storedCollapsed = readStorage(STORAGE_COLLAPSED);
  const isSmallViewport = window.matchMedia('(max-width: 760px)').matches;
  let collapsed = storedCollapsed !== null ? storedCollapsed === '1' : isSmallViewport;

  const applyCollapsed = (persist = false) => {
    root.dataset.collapsed = collapsed ? 'true' : 'false';
    toggleBtn?.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (persist) writeStorage(STORAGE_COLLAPSED, collapsed ? '1' : '0');
  };
  applyCollapsed(false);

  // Lever state in normalized H-gate coordinates: nx in [-1, 1], ny in [-1, 1]
  let currentGear: GearId = '1';
  let leverX = GEAR_COORDS['1'].col;
  let leverY = GEAR_COORDS['1'].row;
  let animRaf = 0;
  let judderTimer: number | null = null;
  let suppressScrollUntil = 0;

  // Clutch state (pedal button or Shift key)
  let pedalHeld = false;
  let shiftHeld = false;
  const isClutchIn = () => pedalHeld || shiftHeld;

  const syncClutchUi = () => {
    const active = isClutchIn();
    root.dataset.clutch = active ? 'true' : 'false';
    clutchBtn?.setAttribute('aria-pressed', active ? 'true' : 'false');
  };

  const renderKnob = (nx: number, ny: number, judderX = 0, judderY = 0) => {
    // Map normalized [-1, 1] onto the plate's engraved channel centers (in %)
    // Columns at 18%, 50%, 82%; rows at 20%, 50%, 80%
    const leftPct = 50 + nx * 32;
    const topPct = 50 + ny * 30;
    knob.style.left = `${leftPct}%`;
    knob.style.top = `${topPct}%`;
    knob.style.transform = `translate(calc(-50% + ${judderX}px), calc(-50% + ${judderY}px))`;

    if (shaft) {
      // Short angled shaft connecting center boot to knob
      const dx = nx * 22;
      const dy = ny * 18;
      const len = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      shaft.style.width = `${len}px`;
      shaft.style.transform = `translate(0, -50%) rotate(${angle}deg)`;
    }
  };

  const setActiveGearUi = (gear: GearId) => {
    currentGear = gear;
    const spec = gears[gear];
    for (const btn of gateBtns) {
      const active = btn.dataset.gear === gear;
      if (active) btn.setAttribute('aria-current', 'location');
      else btn.removeAttribute('aria-current');
    }
    if (readout && spec) readout.textContent = `${gear} · ${spec.label.toUpperCase()}`;
    if (badge) badge.textContent = gear;
  };

  const cancelAnim = () => {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
  };

  /**
   * Animates the lever smoothly through the neutral rail to target (tx, ty).
   */
  const animateTo = (tx: number, ty: number, totalMs = 240, onDone?: () => void) => {
    cancelAnim();
    if (prefersReducedMotion() || totalMs <= 0) {
      leverX = tx;
      leverY = ty;
      renderKnob(leverX, leverY);
      onDone?.();
      return;
    }

    const sx = leverX;
    const sy = leverY;
    // Build 3-legged H-gate path if changing columns, else direct vertical throw
    const waypoints: [number, number][] = [[sx, sy]];
    if (Math.abs(sx - tx) > 0.05) {
      if (Math.abs(sy) > 0.05) waypoints.push([sx, 0]);
      waypoints.push([tx, 0]);
    }
    waypoints.push([tx, ty]);

    // Compute cumulative segment lengths
    const segLens: number[] = [];
    let totalLen = 0;
    for (let i = 1; i < waypoints.length; i++) {
      const len = Math.hypot(waypoints[i][0] - waypoints[i - 1][0], waypoints[i][1] - waypoints[i - 1][1]);
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen < 0.001) {
      leverX = tx;
      leverY = ty;
      renderKnob(leverX, leverY);
      onDone?.();
      return;
    }

    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / totalMs);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - p, 3);
      let dist = eased * totalLen;

      for (let i = 0; i < segLens.length; i++) {
        if (dist <= segLens[i] || i === segLens.length - 1) {
          const frac = segLens[i] > 0 ? Math.min(1, dist / segLens[i]) : 1;
          leverX = waypoints[i][0] + (waypoints[i + 1][0] - waypoints[i][0]) * frac;
          leverY = waypoints[i][1] + (waypoints[i + 1][1] - waypoints[i][1]) * frac;
          break;
        }
        dist -= segLens[i];
      }

      renderKnob(leverX, leverY);
      if (p < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        animRaf = 0;
        leverX = tx;
        leverY = ty;
        renderKnob(leverX, leverY);
        onDone?.();
      }
    };
    animRaf = requestAnimationFrame(step);
  };

  const triggerJudder = (onSeated: () => void) => {
    if (prefersReducedMotion()) {
      onSeated();
      return;
    }
    if (judderTimer !== null) clearTimeout(judderTimer);
    const start = performance.now();
    const duration = 150;
    const shake = (now: number) => {
      const dt = now - start;
      if (dt < duration) {
        const jx = (Math.random() - 0.5) * 5;
        const jy = (Math.random() - 0.5) * 4;
        renderKnob(leverX, leverY, jx, jy);
        animRaf = requestAnimationFrame(shake);
      } else {
        animRaf = 0;
        renderKnob(leverX, leverY, 0, 0);
        onSeated();
      }
    };
    animRaf = requestAnimationFrame(shake);
  };

  const navigateToGear = (gear: GearId) => {
    const spec = gears[gear];
    if (!spec) return;
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';

    if (spec.target === 'top') {
      window.scrollTo({ top: 0, behavior });
      return;
    }
    if (spec.target.startsWith('#')) {
      const el = document.querySelector(spec.target);
      if (el) {
        el.scrollIntoView({ behavior, block: 'start' });
        return;
      }
      if (spec.target === '#main') {
        window.scrollTo({ top: 0, behavior });
      }
      return;
    }
    window.location.href = spec.target;
  };

  const shiftToGear = (gear: GearId, opts: { navigate: boolean; sound: boolean; animate: boolean }) => {
    const coord = GEAR_COORDS[gear];
    if (!coord) return;
    if (opts.navigate) {
      suppressScrollUntil = performance.now() + 750;
    }

    const seat = () => {
      setActiveGearUi(gear);
      if (opts.navigate) navigateToGear(gear);
    };

    const doSeatFeedback = () => {
      if (!opts.sound) {
        seat();
        return;
      }
      audio.unlock();
      if (isClutchIn()) {
        audio.playClunk();
        seat();
      } else {
        audio.playGrind();
        triggerJudder(() => {
          audio.playClunk();
          seat();
        });
      }
    };

    if (opts.animate) {
      animateTo(coord.col, coord.row, 220, doSeatFeedback);
    } else {
      leverX = coord.col;
      leverY = coord.row;
      renderKnob(leverX, leverY);
      doSeatFeedback();
    }
  };

  // Initialize knob in Gear 1
  setActiveGearUi('1');
  renderKnob(leverX, leverY);

  // ── Pointer Dragging along H-Gate Channels ─────────────────────────────────
  let isDragging = false;
  let activePointerId: number | null = null;
  let lastDetentGear: GearId | null = null;

  const clientToNormalized = (clientX: number, clientY: number): [number, number] => {
    const rect = plate.getBoundingClientRect();
    const px = (clientX - rect.left) / Math.max(1, rect.width);
    const py = (clientY - rect.top) / Math.max(1, rect.height);
    const nx = Math.max(-1, Math.min(1, (px - 0.5) / 0.32));
    const ny = Math.max(-1, Math.min(1, (py - 0.5) / 0.30));
    return [nx, ny];
  };

  const nearestCol = (nx: number): -1 | 0 | 1 => {
    if (nx < -0.5) return -1;
    if (nx > 0.5) return 1;
    return 0;
  };

  const constrainToHGate = (rawX: number, rawY: number): [number, number] => {
    // Currently in a vertical leg? Stay locked to its column until returning to neutral rail
    if (Math.abs(leverY) >= 0.22) {
      const col = nearestCol(leverX);
      const minY = col === 1 ? 0 : -1; // Column +1 only has R at bottom (+1)
      const ny = Math.max(minY, Math.min(1, rawY));
      if (Math.abs(ny) < 0.22) {
        return [rawX, 0];
      }
      return [col, ny];
    }

    // In neutral rail (|leverY| < 0.22): can slide horizontally, or enter a gate if near a column
    const col = nearestCol(rawX);
    const distToCol = Math.abs(rawX - col);
    if (distToCol < 0.34 && Math.abs(rawY) >= 0.22) {
      if (col === 1 && rawY < 0) {
        // No top gate on column +1
        return [rawX, 0];
      }
      return [col, Math.max(-1, Math.min(1, rawY))];
    }
    return [rawX, 0];
  };

  const findGateAt = (nx: number, ny: number, threshold: number): GearId | null => {
    const col = nearestCol(nx);
    if (Math.abs(nx - col) > 0.25) return null;
    if (ny <= -threshold) {
      if (col === -1) return '1';
      if (col === 0) return '3';
    } else if (ny >= threshold) {
      if (col === -1) return '2';
      if (col === 0) return '4';
      if (col === 1) return 'R';
    }
    return null;
  };

  const onKnobPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    audio.unlock();
    cancelAnim();
    isDragging = true;
    activePointerId = e.pointerId;
    lastDetentGear = findGateAt(leverX, leverY, 0.7);
    root.dataset.dragging = 'true';
    try {
      knob.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const [rawX, rawY] = clientToNormalized(e.clientX, e.clientY);
    const [cx, cy] = constrainToHGate(rawX, rawY);
    leverX = cx;
    leverY = cy;

    // Detent snap feedback when crossing 70% of throw
    const detent = findGateAt(cx, cy, 0.7);
    if (detent && detent !== lastDetentGear) {
      audio.playDetent();
      lastDetentGear = detent;
    } else if (!detent) {
      lastDetentGear = null;
    }

    // Visual snap toward gate seat past 75% throw
    const visY = detent ? Math.sign(cy) * Math.min(1, Math.abs(cy) + 0.12) : cy;
    renderKnob(cx, visY);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    isDragging = false;
    activePointerId = null;
    root.dataset.dragging = 'false';
    try {
      if (knob.hasPointerCapture(e.pointerId)) knob.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const landed = findGateAt(leverX, leverY, 0.65);
    if (landed) {
      shiftToGear(landed, { navigate: true, sound: true, animate: false });
    } else {
      // Light spring back to currently engaged gear
      const home = GEAR_COORDS[currentGear];
      animateTo(home.col, home.row, 180);
    }
  };

  // ── Keyboard Control on Knob ───────────────────────────────────────────────
  const onKnobKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    audio.unlock();
    const col = nearestCol(leverX);

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (leverY > 0.2) {
        animateTo(col, 0, 120);
        audio.playDetent();
      } else if (col === -1) {
        shiftToGear('1', { navigate: true, sound: true, animate: true });
      } else if (col === 0) {
        shiftToGear('3', { navigate: true, sound: true, animate: true });
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (leverY < -0.2) {
        animateTo(col, 0, 120);
        audio.playDetent();
      } else if (col === -1) {
        shiftToGear('2', { navigate: true, sound: true, animate: true });
      } else if (col === 0) {
        shiftToGear('4', { navigate: true, sound: true, animate: true });
      } else if (col === 1) {
        shiftToGear('R', { navigate: true, sound: true, animate: true });
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextCol = Math.max(-1, col - 1) as -1 | 0 | 1;
      animateTo(nextCol, 0, 140);
      audio.playDetent();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextCol = Math.min(1, col + 1) as -1 | 0 | 1;
      animateTo(nextCol, 0, 140);
      audio.playDetent();
    }
  };

  // ── Gate Buttons, Clutch, Collapse Toggle ──────────────────────────────────
  const onGateClick = (e: Event) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const id = btn.dataset.gear as GearId;
    if (id) shiftToGear(id, { navigate: true, sound: true, animate: true });
  };

  const onClutchDown = () => {
    audio.unlock();
    pedalHeld = true;
    syncClutchUi();
    audio.playDetent();
  };
  const onClutchUp = () => {
    pedalHeld = false;
    syncClutchUi();
  };
  const onClutchKeyDown = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      audio.unlock();
      pedalHeld = !pedalHeld;
      syncClutchUi();
      audio.playDetent();
    }
  };

  const onShiftKey = (e: KeyboardEvent) => {
    if (e.key === 'Shift') {
      shiftHeld = e.type === 'keydown';
      syncClutchUi();
    }
  };

  const onToggleClick = () => {
    audio.unlock();
    collapsed = !collapsed;
    applyCollapsed(true);
    audio.playDetent();
  };

  // ── Scroll Sync on Home Page ───────────────────────────────────────────────
  let scrollObserver: IntersectionObserver | null = null;
  const visibleRatios = new Map<GearId, number>();

  const pickScrollGear = () => {
    if (!isHome || isDragging || performance.now() < suppressScrollUntil) return;

    // Near very top -> Gear 1 (Sandbox)
    if (window.scrollY < 100) {
      if (currentGear !== '1') {
        shiftToGear('1', { navigate: false, sound: false, animate: true });
      }
      return;
    }

    // Near very bottom -> Gear 4 (Contact)
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48) {
      if (currentGear !== '4') {
        shiftToGear('4', { navigate: false, sound: false, animate: true });
      }
      return;
    }

    // Reading line: the engaged gear is the last section whose top has passed 35% of the
    // viewport. (Visible-ratio picking failed for tall sections like Work, whose ratio stays
    // small, so About and Contact never won.)
    const line = window.innerHeight * 0.35;
    let bestGear: GearId | null = null;
    document.querySelectorAll<HTMLElement>('[data-shifter-section]').forEach((el) => {
      if (el.getBoundingClientRect().top <= line) bestGear = el.dataset.shifterSection as GearId;
    });
    if (bestGear && bestGear !== currentGear) {
      shiftToGear(bestGear, { navigate: false, sound: false, animate: true });
    }
  };

  const onScroll = () => {
    pickScrollGear();
  };

  if (isHome && typeof IntersectionObserver !== 'undefined') {
    const sections: [GearId, Element | null][] = [
      ['1', document.querySelector('#main > section:first-child') || document.querySelector('[data-sandbox-root]')],
      ['2', document.querySelector('#about')],
      ['3', document.querySelector('#work')],
      ['4', document.querySelector('#contact')],
    ];
    scrollObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const gear = (entry.target as HTMLElement).dataset.shifterSection as GearId | undefined;
          if (gear) visibleRatios.set(gear, entry.intersectionRatio);
        }
        pickScrollGear();
      },
      { threshold: [0, 0.15, 0.35, 0.6, 0.85] }
    );

    for (const [gear, el] of sections) {
      if (el instanceof HTMLElement) {
        el.dataset.shifterSection = gear;
        scrollObserver.observe(el);
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Bind listeners
  knob.addEventListener('pointerdown', onKnobPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  knob.addEventListener('keydown', onKnobKeyDown);

  gateBtns.forEach((b) => b.addEventListener('click', onGateClick));
  clutchBtn?.addEventListener('pointerdown', onClutchDown);
  window.addEventListener('pointerup', onClutchUp);
  clutchBtn?.addEventListener('keydown', onClutchKeyDown);
  window.addEventListener('keydown', onShiftKey);
  window.addEventListener('keyup', onShiftKey);
  toggleBtn?.addEventListener('click', onToggleClick);

  return () => {
    cancelAnim();
    if (judderTimer !== null) clearTimeout(judderTimer);
    scrollObserver?.disconnect();
    window.removeEventListener('scroll', onScroll);
    knob.removeEventListener('pointerdown', onKnobPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    knob.removeEventListener('keydown', onKnobKeyDown);
    gateBtns.forEach((b) => b.removeEventListener('click', onGateClick));
    clutchBtn?.removeEventListener('pointerdown', onClutchDown);
    window.removeEventListener('pointerup', onClutchUp);
    clutchBtn?.removeEventListener('keydown', onClutchKeyDown);
    window.removeEventListener('keydown', onShiftKey);
    window.removeEventListener('keyup', onShiftKey);
    toggleBtn?.removeEventListener('click', onToggleClick);
    audio.destroy();
  };
}
