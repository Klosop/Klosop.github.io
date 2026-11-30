import type { AgentRegistry } from './agents';
import { SandboxAudio } from './audio';
import { BRUSH_SIZES, TOOL_BY_ID, TOOL_GROUPS, TOOLS, type ToolGroup, type ToolId } from './materials';
import { SandboxRenderer } from './render';
import { SandboxSim } from './sim';

export { BRUSH_SIZES, TOOL_GROUPS, TOOLS, type ToolGroup, type ToolId };
export { type ExplosionImpulse, type LightningStrikeEvent, type SandboxAgent, type SimCellQuery } from './agents';

export const GRID_W = 280;
export const GRID_H = 158;

export type SandboxMode = 'hero' | 'full';

export interface SandboxHandle {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly agents: AgentRegistry;
  getAgentCount(): number;
  setTool(id: string): void;
  setBrush(size: number): void;
  paintAt(gridX: number, gridY: number): void;
  hasDrawn(): boolean;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  stepOnce(): void;
  toggleLogo(): boolean;
  clear(): void;
  reset(): void;
  setSoundEnabled(on: boolean): void;
  destroy(): void;
}

const STEP_MS = 1000 / 60;
const IDLE_ATTRACT_MS = 20000;
const REDUCED_SETTLE_MS = 1600;

function isSingleClickTool(tool: ToolId): boolean {
  return (
    tool === 'lightning' ||
    tool === 'caveman' ||
    tool === 'rabbit' ||
    tool === 'bird' ||
    tool === 'fish'
  );
}

function pickGridDimensions(mode: SandboxMode): [number, number] {
  if (mode === 'hero') return [GRID_W, GRID_H];
  const isPhone =
    typeof window !== 'undefined' &&
    (window.innerWidth <= 720 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));
  // Phones get a nimble 300x200 grid (>= 30 fps); desktop gets crisp 480x270 (~16:9)
  return isPhone ? [300, 200] : [480, 270];
}

export function mountSandbox(
  canvas: HTMLCanvasElement,
  opts?: { mode?: SandboxMode; reducedMotion?: boolean }
): SandboxHandle {
  const mode: SandboxMode = opts?.mode ?? 'hero';
  const [gridW, gridH] = pickGridDimensions(mode);

  const sim = new SandboxSim(gridW, gridH, mode === 'hero');
  const renderer = new SandboxRenderer(canvas, gridW, gridH);
  const audio = new SandboxAudio();

  const mediaReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reducedMotion = Boolean(opts?.reducedMotion ?? mediaReduced);

  let currentTool: ToolId = 'fire';
  let brushRadius = 4;
  let paused = false;

  let isVisible = true;
  let isTabVisible = typeof document !== 'undefined' ? !document.hidden : true;
  let rafId = 0;
  let lastTime = 0;
  let accumulator = 0;

  let isPointerDown = false;
  let activePointerId: number | null = null;
  let lastGridX = 0;
  let lastGridY = 0;
  let activeStrokeTool: ToolId = currentTool;

  let userInteracted = false;
  let userHasDrawn = false;
  let lastInteractionTime = 0;
  let destroyed = false;

  const syncTheme = () => {
    if (typeof window === 'undefined') return;
    const bg =
      getComputedStyle(canvas).getPropertyValue('--bg').trim() ||
      getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) renderer.setBackgroundFromCss(bg);
    renderer.render(sim);
  };

  syncTheme();

  const onTheme = () => syncTheme();

  const clientToGrid = (clientX: number, clientY: number): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    const gx = Math.max(0, Math.min(gridW - 1, Math.floor(nx * gridW)));
    const gy = Math.max(0, Math.min(gridH - 1, Math.floor(ny * gridH)));
    return [gx, gy];
  };

  const dispatchStepAudio = (ev: ReturnType<SandboxSim['step']>) => {
    if (ev.thunderDelayMs > 0) audio.playThunder(ev.thunderDelayMs);
    if (ev.boom > 0) audio.playBoom(ev.boom);
    if (ev.pop > 0) audio.playPowderPop();
    if (ev.sizzle > 0) audio.playSizzle();
    if (ev.spark > 0 && ev.thunderDelayMs === 0) audio.playZap();
    if (ev.steam > 0) audio.playSteamHiss();
    if (ev.fire > 0) audio.playFireCrackle(ev.fire);
  };

  const applyShake = () => {
    if (reducedMotion || sim.shake <= 0.02) {
      if (canvas.style.transform) canvas.style.transform = '';
      return;
    }
    const maxPx = mode === 'full' ? 7.5 : 2.2;
    const sx = (Math.random() - 0.5) * 2 * maxPx * sim.shake;
    const sy = (Math.random() - 0.5) * 2 * maxPx * sim.shake;
    canvas.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
  };

  const markInteraction = () => {
    audio.unlock();
    userInteracted = true;
    lastInteractionTime = performance.now();
    if (reducedMotion && rafId === 0 && isVisible && isTabVisible && !paused) {
      startLoop();
    }
  };

  const resolveStrokeTool = (e: PointerEvent): ToolId => {
    if (e.button === 2 || (e.buttons & 2) !== 0 || e.shiftKey || e.altKey) {
      return 'eraser';
    }
    return currentTool;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    markInteraction();
    isPointerDown = true;
    activePointerId = e.pointerId;
    activeStrokeTool = resolveStrokeTool(e);

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    const [gx, gy] = clientToGrid(e.clientX, e.clientY);
    lastGridX = gx;
    lastGridY = gy;
    userHasDrawn = true;
    sim.paintLine(gx, gy, gx, gy, activeStrokeTool, brushRadius);
    if (activeStrokeTool === 'lightning') {
      audio.playThunder(Math.round(45 + (gy / gridH) * 190));
    } else {
      audio.playDrawFoley(activeStrokeTool);
    }
    renderer.render(sim);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isPointerDown || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    lastInteractionTime = performance.now();
    activeStrokeTool = resolveStrokeTool(e);
    const [gx, gy] = clientToGrid(e.clientX, e.clientY);
    if (!isSingleClickTool(activeStrokeTool)) {
      sim.paintLine(lastGridX, lastGridY, gx, gy, activeStrokeTool, brushRadius);
      audio.playDrawFoley(activeStrokeTool);
      if (paused) renderer.render(sim);
    }
    lastGridX = gx;
    lastGridY = gy;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    isPointerDown = false;
    activePointerId = null;
    lastInteractionTime = performance.now();
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  const onFirstKey = () => audio.unlock();

  const onVisibilityChange = () => {
    isTabVisible = !document.hidden;
    if (isTabVisible && isVisible && !paused) {
      lastTime = performance.now();
      if (!reducedMotion || isPointerDown) startLoop();
    } else {
      stopLoop();
    }
  };

  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        isVisible = entry.isIntersecting;
        if (isVisible && isTabVisible && !paused) {
          lastTime = performance.now();
          if (!reducedMotion || isPointerDown) startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.02 }
    );
    observer.observe(canvas);
  }

  const loop = (now: number) => {
    if (destroyed || !isVisible || !isTabVisible || paused) {
      rafId = 0;
      return;
    }

    if (reducedMotion && !isPointerDown && now - lastInteractionTime > REDUCED_SETTLE_MS) {
      rafId = 0;
      return;
    }

    const dt = Math.min(50, Math.max(0, now - lastTime));
    lastTime = now;
    accumulator += dt;

    const attractActive =
      mode === 'hero' &&
      !reducedMotion &&
      (!userInteracted || now - lastInteractionTime > IDLE_ATTRACT_MS);

    let steps = 0;
    let totalFire = 0;
    let totalSpark = 0;
    let totalSteam = 0;
    let totalBoom = 0;
    let totalPop = 0;
    let totalSizzle = 0;
    let thunderDelayMs = 0;

    while (accumulator >= STEP_MS && steps < 3) {
      if (isPointerDown && !isSingleClickTool(activeStrokeTool)) {
        sim.paintCircle(lastGridX, lastGridY, activeStrokeTool, brushRadius);
      }
      const ev = sim.step(attractActive);
      totalFire += ev.fire;
      totalSpark += ev.spark;
      totalSteam += ev.steam;
      totalBoom += ev.boom;
      totalPop += ev.pop;
      totalSizzle += ev.sizzle;
      if (ev.thunderDelayMs > 0) thunderDelayMs = ev.thunderDelayMs;
      accumulator -= STEP_MS;
      steps++;
    }

    if (steps > 0) {
      renderer.render(sim);
      applyShake();
      dispatchStepAudio({
        fire: totalFire,
        spark: totalSpark,
        steam: totalSteam,
        plant: 0,
        regrow: 0,
        boom: totalBoom,
        pop: totalPop,
        sizzle: totalSizzle,
        thunderDelayMs,
      });
    }

    rafId = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (destroyed || rafId !== 0 || paused) return;
    lastTime = performance.now();
    accumulator = 0;
    rafId = requestAnimationFrame(loop);
  };

  const stopLoop = () => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onFirstKey, { passive: true });
  window.addEventListener('klosop:theme', onTheme);
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (!reducedMotion && isVisible && isTabVisible) {
    startLoop();
  }

  return {
    gridWidth: gridW,
    gridHeight: gridH,
    agents: sim.agents,
    getAgentCount() {
      return sim.lifeSystem.count;
    },
    setTool(id: string) {
      if (id in TOOL_BY_ID) {
        currentTool = id as ToolId;
        audio.unlock();
        audio.playKeycap();
      }
    },
    setBrush(size: number) {
      brushRadius = Math.max(1, Math.min(16, Math.round(size)));
      audio.unlock();
      audio.playKeycap();
    },
    paintAt(gridX: number, gridY: number) {
      markInteraction();
      userHasDrawn = true;
      const gx = Math.max(0, Math.min(gridW - 1, Math.round(gridX)));
      const gy = Math.max(0, Math.min(gridH - 1, Math.round(gridY)));
      sim.paintLine(gx, gy, gx, gy, currentTool, brushRadius);
      if (currentTool === 'lightning') {
        audio.playThunder(Math.round(45 + (gy / gridH) * 190));
      } else {
        audio.playDrawFoley(currentTool);
      }
      renderer.render(sim);
    },
    hasDrawn() {
      return userHasDrawn;
    },
    setPaused(next: boolean) {
      paused = next;
      if (paused) stopLoop();
      else if (isVisible && isTabVisible && !reducedMotion) startLoop();
    },
    isPaused() {
      return paused;
    },
    stepOnce() {
      const ev = sim.step(false);
      renderer.render(sim);
      applyShake();
      dispatchStepAudio(ev);
    },
    toggleLogo() {
      audio.unlock();
      const on = sim.toggleLogo();
      renderer.render(sim);
      audio.playKeycap();
      return on;
    },
    clear() {
      audio.unlock();
      userHasDrawn = false;
      sim.clearChamber();
      if (sim.logoEnabled) sim.stampLogo();
      renderer.render(sim);
      audio.playReset();
    },
    reset() {
      audio.unlock();
      userHasDrawn = false;
      sim.reset();
      renderer.render(sim);
      audio.playReset();
    },
    setSoundEnabled(on: boolean) {
      audio.setEnabled(on);
    },
    destroy() {
      destroyed = true;
      stopLoop();
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      canvas.style.transform = '';
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onFirstKey);
      window.removeEventListener('klosop:theme', onTheme);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      audio.destroy();
    },
  };
}
