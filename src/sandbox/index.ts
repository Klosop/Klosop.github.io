import { SandboxAudio } from './audio';
import { BRUSH_SIZES, TOOL_BY_ID, TOOLS, type ToolId } from './materials';
import { SandboxRenderer } from './render';
import { SandboxSim } from './sim';

export { BRUSH_SIZES, TOOLS, type ToolId };
export const GRID_W = 280;
export const GRID_H = 158;

export interface SandboxHandle {
  setTool(id: string): void;
  setBrush(size: number): void;
  paintAt(gridX: number, gridY: number): void;
  hasDrawn(): boolean;
  reset(): void;
  setSoundEnabled(on: boolean): void;
  destroy(): void;
}

const STEP_MS = 1000 / 60;
const IDLE_ATTRACT_MS = 20000;
const REDUCED_SETTLE_MS = 1600;

export function mountSandbox(
  canvas: HTMLCanvasElement,
  opts?: { reducedMotion?: boolean }
): SandboxHandle {
  const sim = new SandboxSim(GRID_W, GRID_H);
  const renderer = new SandboxRenderer(canvas, GRID_W, GRID_H);
  const audio = new SandboxAudio();

  const mediaReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reducedMotion = Boolean(opts?.reducedMotion ?? mediaReduced);

  let currentTool: ToolId = 'fire';
  let brushRadius = 4;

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

  // Sync canvas background from CSS --bg at mount and on 'klosop:theme'
  const syncTheme = () => {
    if (typeof window === 'undefined') return;
    const bg =
      getComputedStyle(canvas).getPropertyValue('--bg').trim() ||
      getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) {
      renderer.setBackgroundFromCss(bg);
    }
    renderer.render(sim);
  };

  syncTheme();

  const onTheme = () => {
    syncTheme();
  };

  const clientToGrid = (clientX: number, clientY: number): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    const gx = Math.max(0, Math.min(GRID_W - 1, Math.floor(nx * GRID_W)));
    const gy = Math.max(0, Math.min(GRID_H - 1, Math.floor(ny * GRID_H)));
    return [gx, gy];
  };

  const markInteraction = () => {
    audio.unlock();
    userInteracted = true;
    lastInteractionTime = performance.now();
    if (reducedMotion && rafId === 0 && isVisible && isTabVisible) {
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
      // Ignore synthetic events without active pointer
    }

    const [gx, gy] = clientToGrid(e.clientX, e.clientY);
    lastGridX = gx;
    lastGridY = gy;
    userHasDrawn = true;
    sim.paintLine(gx, gy, gx, gy, activeStrokeTool, brushRadius);
    audio.playDrawFoley(activeStrokeTool);
    renderer.render(sim);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isPointerDown || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    lastInteractionTime = performance.now();
    activeStrokeTool = resolveStrokeTool(e);
    const [gx, gy] = clientToGrid(e.clientX, e.clientY);
    sim.paintLine(lastGridX, lastGridY, gx, gy, activeStrokeTool, brushRadius);
    lastGridX = gx;
    lastGridY = gy;
    audio.playDrawFoley(activeStrokeTool);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    isPointerDown = false;
    activePointerId = null;
    lastInteractionTime = performance.now();
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  const onFirstKey = () => {
    audio.unlock();
  };

  const onVisibilityChange = () => {
    isTabVisible = !document.hidden;
    if (isTabVisible && isVisible) {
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
        if (isVisible && isTabVisible) {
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
    if (destroyed || !isVisible || !isTabVisible) {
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
      !reducedMotion && (!userInteracted || now - lastInteractionTime > IDLE_ATTRACT_MS);

    let steps = 0;
    let totalFire = 0;
    let totalSpark = 0;
    let totalSteam = 0;

    while (accumulator >= STEP_MS && steps < 3) {
      if (isPointerDown && activeStrokeTool !== 'lightning') {
        sim.paintCircle(lastGridX, lastGridY, activeStrokeTool, brushRadius);
      }
      const ev = sim.step(attractActive);
      totalFire += ev.fire;
      totalSpark += ev.spark;
      totalSteam += ev.steam;
      accumulator -= STEP_MS;
      steps++;
    }

    if (steps > 0) {
      renderer.render(sim);
      if (totalSpark > 0) audio.playZap();
      if (totalSteam > 0) audio.playSteamHiss();
      if (totalFire > 0) audio.playFireCrackle(totalFire);
    }

    rafId = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (destroyed || rafId !== 0) return;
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
      const gx = Math.max(0, Math.min(GRID_W - 1, Math.round(gridX)));
      const gy = Math.max(0, Math.min(GRID_H - 1, Math.round(gridY)));
      sim.paintLine(gx, gy, gx, gy, currentTool, brushRadius);
      audio.playDrawFoley(currentTool);
      renderer.render(sim);
    },
    hasDrawn() {
      return userHasDrawn;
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
