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
  TNT_SIZZLE,
  TNT_STRIPE,
  WATER_CHARGED,
} from './materials';
import type { SandboxSim } from './sim';

const TNT_BAND = packRGBA(234, 217, 176, 255);
const TNT_SEAM = packRGBA(126, 22, 16, 255);
const TNT_INK = packRGBA(30, 25, 22, 255);

const BOLT_CORE_BRIGHT = packRGBA(255, 255, 255, 255);
const BOLT_CORE_DIM = packRGBA(198, 232, 255, 255);
const BOLT_HALO_BRIGHT = packRGBA(191, 239, 255, 255); // #bfefff
const BOLT_HALO_DIM = packRGBA(108, 174, 224, 255);
const BOLT_BR1_BRIGHT = packRGBA(218, 246, 255, 255);
const BOLT_BR1_DIM = packRGBA(116, 178, 224, 255);
const BOLT_BR2_BRIGHT = packRGBA(158, 216, 252, 255);
const BOLT_BR2_DIM = packRGBA(82, 134, 186, 255);

const SHOCK_BRIGHT = packRGBA(255, 246, 218, 255);
const SHOCK_MID = packRGBA(255, 198, 122, 255);
const SHOCK_FADE = packRGBA(186, 118, 72, 255);

function darkenScorch(c: number): number {
  const r = ((c & 0xff) * 144) >> 8;
  const g = (((c >> 8) & 0xff) * 138) >> 8;
  const b = (((c >> 16) & 0xff) * 134) >> 8;
  return (0xff << 24) | (b << 16) | (g << 8) | r;
}

/**
 * High-speed single-ImageData renderer with pixel-true lightning bolts,
 * expanding shockwaves, surface scorch marks, flying ballistic debris, and Phase B agents.
 */
export class SandboxRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels: Uint32Array;
  private readonly width: number;
  private readonly height: number;

  private bgR = 14;
  private bgG = 13;
  private bgB = 12;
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
    this.bgR = data[0];
    this.bgG = data[1];
    this.bgB = data[2];

    this.bgColor = packRGBA(this.bgR, this.bgG, this.bgB, 255);
    const luma = 0.299 * this.bgR + 0.587 * this.bgG + 0.114 * this.bgB;
    const delta = luma < 128 ? 14 : -18;
    this.bgDotColor = packRGBA(
      Math.max(0, Math.min(255, this.bgR + delta)),
      Math.max(0, Math.min(255, this.bgG + delta)),
      Math.max(0, Math.min(255, this.bgB + delta)),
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
    const scorch = sim.scorch;
    const pixels = this.pixels;
    const tick = sim.tick;

    // Sky flash lifts background brightness ~25% for 2-3 frames during lightning / blast
    let bgColor = this.bgColor;
    let bgDotColor = this.bgDotColor;
    if (sim.skyFlash > 0.04 || sim.blastFlash > 0.04) {
      const skyF = Math.min(1, sim.skyFlash);
      const blastF = Math.min(1, sim.blastFlash * 0.55);
      const useBlast = blastF > skyF;
      const f = useBlast ? blastF : skyF;
      const rBoost = useBlast ? 92 : 60;
      const gBoost = useBlast ? 58 : 66;
      const bBoost = useBlast ? 28 : 76;
      bgColor = packRGBA(
        Math.min(255, Math.round(this.bgR + rBoost * f)),
        Math.min(255, Math.round(this.bgG + gBoost * f)),
        Math.min(255, Math.round(this.bgB + bBoost * f)),
        255
      );
      bgDotColor = bgColor;
    }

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
              pixels[idx] = EMBER_RAMP[temp[idx] > 180 ? 2 : 0];
            } else {
              pixels[idx] = MATERIAL_PALETTES[MAT.METAL][(x + y + variant[idx]) & 7];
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
          case MAT.OIL: {
            // Subtle iridescent sheen on oil surface
            const sheen = (variant[idx] + ((x + (tick >> 3)) & 3)) & 7;
            pixels[idx] = MATERIAL_PALETTES[MAT.OIL][sheen];
            break;
          }
          case MAT.GLASS: {
            // Translucent crystalline sheen
            const gIdx = ((x - y) & 3) === 0 ? 3 : variant[idx];
            pixels[idx] = MATERIAL_PALETTES[MAT.GLASS][gIdx];
            break;
          }
          case MAT.TNT: {
            if (life[idx] > 0 && ((tick >> 1) & 1) === 0) {
              pixels[idx] = TNT_SIZZLE;
            } else {
              const bandRow = y & 7;
              if (bandRow === 3 || bandRow === 4) {
                // Tan paper wrapper band with crisp pixel "TNT" stencil bars
                const xm = x % 9;
                const isStencil =
                  (bandRow === 3 && (xm === 1 || xm === 2 || xm === 3 || xm === 5 || xm === 7)) ||
                  (bandRow === 4 && (xm === 2 || xm === 5 || xm === 6 || xm === 7));
                const surroundedH = x > 0 && x < w - 1 && grid[idx - 1] === MAT.TNT && grid[idx + 1] === MAT.TNT;
                pixels[idx] = surroundedH && isStencil ? TNT_INK : TNT_BAND;
              } else if ((x % 3) === 0) {
                // Vertical dark-red seam between bundled sticks
                pixels[idx] = TNT_SEAM;
              } else {
                pixels[idx] = MATERIAL_PALETTES[MAT.TNT][variant[idx]];
              }
            }
            break;
          }
          case MAT.FUSE: {
            if (life[idx] > 0) {
              pixels[idx] = ((tick + x + y) & 1) ? FIRE_RAMP[5] : FIRE_RAMP[3];
            } else {
              const weave = ((x + y) & 1) ? (variant[idx] & 3) : 4 + (variant[idx] & 3);
              pixels[idx] = MATERIAL_PALETTES[MAT.FUSE][weave];
            }
            break;
          }
          case MAT.COFFEE: {
            if (charge[idx] >= 6) {
              pixels[idx] = WATER_CHARGED;
            } else {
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
            pixels[idx] = SMOKE_RAMP[Math.min(SMOKE_RAMP.length - 1, life[idx] >> 4)];
            break;
          }
          case MAT.STEAM: {
            pixels[idx] = STEAM_RAMP[Math.min(STEAM_RAMP.length - 1, life[idx] >> 4)];
            break;
          }
          case MAT.SPARK: {
            pixels[idx] = ((tick + x + y) & 1) ? SPARK_CORE : SPARK_CYAN;
            break;
          }
          case MAT.WOOD: {
            pixels[idx] = MATERIAL_PALETTES[MAT.WOOD][(variant[idx] + (y & 3)) & 7];
            break;
          }
          default: {
            const pal = MATERIAL_PALETTES[mat];
            pixels[idx] = pal ? pal[variant[idx]] : bgColor;
            break;
          }
        }

        if (scorch[idx] > 0) {
          pixels[idx] = darkenScorch(pixels[idx]);
        }
      }
    }

    // Soft 1px cyan halo around SPARK and high-charge cells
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

    // Draw expanding pixel-true explosion shockwave rings
    if (sim.shockwaves.length > 0) {
      for (const sw of sim.shockwaves) {
        const col = sw.life >= 7 ? SHOCK_BRIGHT : sw.life >= 4 ? SHOCK_MID : SHOCK_FADE;
        this.drawPixelCircle(sw.x | 0, sw.y | 0, sw.radius | 0, col);
      }
    }

    // Draw flying ballistic debris directly into the pixel buffer
    for (let i = 0; i < sim.debrisCount; i++) {
      const dx = sim.dX[i] | 0;
      const dy = sim.dY[i] | 0;
      if (dx < 0 || dx >= w || dy < 0 || dy >= h) continue;
      const dm = sim.dMat[i];
      if (dm === MAT.SPARK) {
        pixels[dy * w + dx] = (i & 1) ? SPARK_CORE : SPARK_CYAN;
      } else if (dm === MAT.EMBER) {
        pixels[dy * w + dx] = EMBER_RAMP[(i + (tick >> 1)) & 3];
      } else {
        const pal = MATERIAL_PALETTES[dm];
        if (pal) pixels[dy * w + dx] = pal[i & 7];
      }
    }

    // Draw crisp, pixel-true branching lightning bolts directly on the cell grid
    if (sim.bolts.length > 0) {
      for (const bolt of sim.bolts) {
        // Strobe pattern: bright on initial strike (11,10) & return strokes (8,7,5); quick decay after
        const bright = bolt.life >= 10 || bolt.life === 8 || bolt.life === 7 || bolt.life === 5;
        const coreCol = bright ? BOLT_CORE_BRIGHT : BOLT_CORE_DIM;
        const haloCol = bright ? BOLT_HALO_BRIGHT : BOLT_HALO_DIM;
        const br1Col = bright ? BOLT_BR1_BRIGHT : BOLT_BR1_DIM;
        const br2Col = bright ? BOLT_BR2_BRIGHT : BOLT_BR2_DIM;

        // 1. Halo pass around main trunk (1-cell #bfefff border) & level-1 branches
        this.drawPixelPolyline(bolt.trunk, haloCol, bright ? 3 : 2);
        for (const br of bolt.branches) {
          if (br.level === 1 && bright) {
            this.drawPixelPolyline(br.points, BOLT_HALO_DIM, 2);
          }
        }

        // 2. Branch cores (dimmer and thinner per level)
        for (const br of bolt.branches) {
          if (br.level >= 2) {
            this.drawPixelPolyline(br.points, br2Col, 1);
          } else {
            this.drawPixelPolyline(br.points, br1Col, 1);
          }
        }

        // 3. Full-brightness main channel core (1-2 cell pure #ffffff)
        this.drawPixelPolyline(bolt.trunk, coreCol, bright ? 2 : 1);

        // 4. White-hot impact bloom (3x3 core + 5x5 halo splash at strike point)
        const bx = bolt.targetX | 0;
        const by = bolt.targetY | 0;
        const bloomR = bright ? 2 : 1;
        for (let dy = -bloomR; dy <= bloomR; dy++) {
          const py = by + dy;
          if (py < 0 || py >= h) continue;
          for (let dx = -bloomR; dx <= bloomR; dx++) {
            const px = bx + dx;
            if (px < 0 || px >= w) continue;
            const manhattan = Math.abs(dx) + Math.abs(dy);
            if (manhattan <= 2) {
              pixels[py * w + px] = coreCol;
            } else if (manhattan <= 3) {
              pixels[py * w + px] = haloCol;
            }
          }
        }
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);

    // Phase B hook: render any registered non-grid creature agents
    sim.agents.renderAll(this.ctx, w, h);
  }

  private plotPixel(x: number, y: number, color: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    this.pixels[y * this.width + x] = color;
  }

  private drawPixelLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: number,
    thickness: number
  ): void {
    let cx = x0 | 0;
    let cy = y0 | 0;
    const tx = x1 | 0;
    const ty = y1 | 0;
    const dx = Math.abs(tx - cx);
    const dy = Math.abs(ty - cy);
    const sx = cx < tx ? 1 : -1;
    const sy = cy < ty ? 1 : -1;
    let err = dx - dy;

    let guard = 0;
    while (guard++ < 1024) {
      if (thickness <= 1) {
        this.plotPixel(cx, cy, color);
      } else if (thickness === 2) {
        this.plotPixel(cx, cy, color);
        this.plotPixel(cx + 1, cy, color);
      } else {
        // 3px halo cross/block
        this.plotPixel(cx, cy, color);
        this.plotPixel(cx - 1, cy, color);
        this.plotPixel(cx + 1, cy, color);
        this.plotPixel(cx + 2, cy, color);
        this.plotPixel(cx, cy - 1, color);
        this.plotPixel(cx, cy + 1, color);
      }
      if (cx === tx && cy === ty) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
    }
  }

  private drawPixelPolyline(pts: [number, number][], color: number, thickness: number): void {
    for (let i = 0; i < pts.length - 1; i++) {
      this.drawPixelLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], color, thickness);
    }
  }

  private drawPixelCircle(cx: number, cy: number, r: number, color: number): void {
    if (r <= 0) return;
    let x = r;
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      this.plotPixel(cx + x, cy + y, color);
      this.plotPixel(cx + y, cy + x, color);
      this.plotPixel(cx - y, cy + x, color);
      this.plotPixel(cx - x, cy + y, color);
      this.plotPixel(cx - x, cy - y, color);
      this.plotPixel(cx - y, cy - x, color);
      this.plotPixel(cx + y, cy - x, color);
      this.plotPixel(cx + x, cy - y, color);
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x + 1);
      }
    }
  }
}
