import {
  BG_COLOR,
  BG_DOT_COLOR,
  COFFEE_RAMP,
  EMBER_RAMP,
  FIRE_RAMP,
  HOT_WATER_PALETTE,
  LATTE_RAMP,
  MAT,
  MATERIAL_PALETTES,
  METAL_CHARGED,
  packRGBA,
  REGROW_FLASH,
  SMOKE_RAMP,
  SPARK_CORE,
  SPARK_CYAN,
  SPARK_HALO,
  STEAM_RAMP,
  WATER_CHARGED,
} from './materials';
import type { SandboxSim } from './sim';

/**
 * High-speed single-ImageData renderer using a Uint32Array pixel buffer.
 * Supports live background color updates from CSS --bg / 'klosop:theme'.
 */
export class SandboxRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels: Uint32Array;
  private readonly width: number;
  private readonly height: number;

  private bgColor: number = BG_COLOR;
  private bgDotColor: number = BG_DOT_COLOR;

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D context for sandbox canvas');
    }
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
    this.width = width;
    this.height = height;
    this.imageData = ctx.createImageData(width, height);
    this.pixels = new Uint32Array(this.imageData.data.buffer);
  }

  /**
   * Resolves any CSS color string (hex, rgb, hsl, oklch) into exact RGB bytes
   * and updates the canvas background and subtle technical dot-grid color.
   */
  public setBackgroundFromCss(cssColor: string): void {
    const trimmed = cssColor.trim();
    if (!trimmed) return;

    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const pctx = probe.getContext('2d');
    if (!pctx) return;

    pctx.fillStyle = '#0e0d0c';
    pctx.fillStyle = trimmed;
    pctx.fillRect(0, 0, 1, 1);
    const data = pctx.getImageData(0, 0, 1, 1).data;
    const r = data[0];
    const g = data[1];
    const b = data[2];

    this.bgColor = packRGBA(r, g, b, 255);
    // Subtle dot grid: slightly lighter on dark themes, slightly darker on light themes
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const delta = luma < 128 ? 14 : -18;
    this.bgDotColor = packRGBA(
      Math.max(0, Math.min(255, r + delta)),
      Math.max(0, Math.min(255, g + delta)),
      Math.max(0, Math.min(255, b + delta)),
      255
    );
  }

  public render(sim: SandboxSim): void {
    const w = this.width;
    const h = this.height;
    const grid = sim.grid;
    const life = sim.life;
    const temp = sim.temp;
    const variant = sim.variant;
    const charge = sim.charge;
    const regrowFlash = sim.regrowFlash;
    const pixels = this.pixels;
    const tick = sim.tick;
    const bgColor = this.bgColor;
    const bgDotColor = this.bgDotColor;

    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      const dotRow = (y & 15) === 8;

      for (let x = 0; x < w; x++) {
        const idx = rowOff + x;
        const mat = grid[idx];

        if (mat === MAT.EMPTY) {
          pixels[idx] = dotRow && (x & 15) === 8 ? bgDotColor : bgColor;
          continue;
        }

        if (regrowFlash[idx] > 4) {
          pixels[idx] = REGROW_FLASH;
          continue;
        }

        switch (mat) {
          case MAT.METAL: {
            if (charge[idx] >= 6) {
              pixels[idx] = (charge[idx] & 1) ? SPARK_CORE : METAL_CHARGED;
            } else if (temp[idx] > 110) {
              // Subtle warm glow on hot metal
              const eIdx = temp[idx] > 180 ? 2 : 0;
              pixels[idx] = EMBER_RAMP[eIdx];
            } else {
              const sheen = (x + y + variant[idx]) & 7;
              pixels[idx] = MATERIAL_PALETTES[MAT.METAL][sheen];
            }
            break;
          }
          case MAT.WATER: {
            if (charge[idx] >= 6) {
              pixels[idx] = WATER_CHARGED;
            } else {
              const shimmer = (variant[idx] + ((x + (tick >> 2)) & 3)) & 7;
              pixels[idx] = temp[idx] > 65
                ? HOT_WATER_PALETTE[shimmer]
                : MATERIAL_PALETTES[MAT.WATER][shimmer];
            }
            break;
          }
          case MAT.COFFEE: {
            if (charge[idx] >= 6) {
              pixels[idx] = WATER_CHARGED;
            } else {
              // 4 strength shades from tea-light (0) to espresso-dark (3)
              const str = life[idx];
              const shade = str < 48 ? 0 : str < 110 ? 1 : str < 180 ? 2 : 3;
              pixels[idx] = COFFEE_RAMP[shade];
            }
            break;
          }
          case MAT.LATTE: {
            const str = life[idx];
            const shade = str < 50 ? 0 : str < 115 ? 1 : str < 180 ? 2 : 3;
            pixels[idx] = LATTE_RAMP[shade];
            break;
          }
          case MAT.FILTER: {
            // Subtle woven paper texture
            const weave = ((x ^ y) & 1) ? (variant[idx] & 3) : 4 + (variant[idx] & 3);
            pixels[idx] = MATERIAL_PALETTES[MAT.FILTER][weave];
            break;
          }
          case MAT.FIRE: {
            const l = life[idx];
            const jitter = (x * 7 + y * 13 + tick) & 1;
            const rIdx = Math.min(FIRE_RAMP.length - 1, Math.max(0, (l >> 3) + jitter));
            pixels[idx] = FIRE_RAMP[rIdx];
            break;
          }
          case MAT.EMBER: {
            const pulse = ((tick >> 2) + variant[idx]) & 3;
            const eIdx = Math.min(EMBER_RAMP.length - 1, (life[idx] > 28 ? 2 : 0) + (pulse > 1 ? 2 : 1));
            pixels[idx] = EMBER_RAMP[eIdx];
            break;
          }
          case MAT.SMOKE: {
            const sIdx = Math.min(SMOKE_RAMP.length - 1, life[idx] >> 4);
            pixels[idx] = SMOKE_RAMP[sIdx];
            break;
          }
          case MAT.STEAM: {
            const stIdx = Math.min(STEAM_RAMP.length - 1, life[idx] >> 4);
            pixels[idx] = STEAM_RAMP[stIdx];
            break;
          }
          case MAT.SPARK: {
            pixels[idx] = ((tick + x + y) & 1) ? SPARK_CORE : SPARK_CYAN;
            break;
          }
          case MAT.WOOD: {
            const grain = (variant[idx] + (y & 3)) & 7;
            pixels[idx] = MATERIAL_PALETTES[MAT.WOOD][grain];
            break;
          }
          default: {
            const pal = MATERIAL_PALETTES[mat];
            pixels[idx] = pal ? pal[variant[idx]] : bgColor;
            break;
          }
        }
      }
    }

    // Soft 1px cyan halo around SPARK and high-charge cells on empty neighbors
    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = rowOff + x;
        if (grid[idx] === MAT.SPARK || charge[idx] >= 9) {
          if (grid[idx - 1] === MAT.EMPTY) pixels[idx - 1] = SPARK_HALO;
          if (grid[idx + 1] === MAT.EMPTY) pixels[idx + 1] = SPARK_HALO;
          if (grid[idx - w] === MAT.EMPTY) pixels[idx - w] = SPARK_HALO;
          if (grid[idx + w] === MAT.EMPTY) pixels[idx + w] = SPARK_HALO;
        }
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
  }
}
