import { MAT, type MaterialId, type ToolId, TOOL_BY_ID } from './materials';
import { buildLogoLayout, type LogoLayout } from './logo';

export interface StepEvents {
  fire: number;
  spark: number;
  steam: number;
  plant: number;
  regrow: number;
}

export class SandboxSim {
  public readonly width: number;
  public readonly height: number;
  public readonly size: number;

  public readonly grid: Uint8Array;
  public readonly life: Uint8Array;
  public readonly temp: Uint8Array;
  public readonly variant: Uint8Array;
  public readonly charge: Uint8Array;
  public readonly regrowFlash: Uint8Array;

  private readonly updated: Uint8Array;
  private readonly regrow: Uint16Array;
  private readonly condQueue: Int32Array;
  public readonly logo: LogoLayout;

  public tick = 0;
  private rngState = 0x9e3779b9;
  private attractPhase = 0;
  private attractCooldown = 95;

  public readonly events: StepEvents = {
    fire: 0,
    spark: 0,
    steam: 0,
    plant: 0,
    regrow: 0,
  };

  constructor(width = 280, height = 158) {
    this.width = width;
    this.height = height;
    this.size = width * height;

    this.grid = new Uint8Array(this.size);
    this.life = new Uint8Array(this.size);
    this.temp = new Uint8Array(this.size);
    this.variant = new Uint8Array(this.size);
    this.charge = new Uint8Array(this.size);
    this.regrowFlash = new Uint8Array(this.size);
    this.updated = new Uint8Array(this.size);
    this.regrow = new Uint16Array(this.size);
    this.condQueue = new Int32Array(256);

    this.logo = buildLogoLayout(width, height);
    this.reset();
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return x >>> 0;
  }

  private randRange(n: number): number {
    return this.rand() % n;
  }

  public reset(): void {
    this.grid.fill(MAT.EMPTY);
    this.life.fill(0);
    this.temp.fill(0);
    this.charge.fill(0);
    this.regrowFlash.fill(0);
    this.regrow.fill(0);
    this.updated.fill(0);
    this.tick = 0;
    this.attractPhase = 0;
    this.attractCooldown = 95;

    for (let i = 0; i < this.size; i++) {
      this.variant[i] = this.rand() & 7;
    }

    // Indestructible stone bedrock at the bottom 2 rows
    const w = this.width;
    const h = this.height;
    for (let y = h - 2; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        this.grid[rowOff + x] = MAT.STONE;
      }
    }

    // Stamp initial KLOSOP logo from home map
    const { home, homeIndices } = this.logo;
    for (let k = 0; k < homeIndices.length; k++) {
      const idx = homeIndices[k];
      this.grid[idx] = home[idx];
    }

    this.seedInitialDunes();
  }

  private seedInitialDunes(): void {
    const w = this.width;
    const floorY = this.height - 3;
    for (let x = 10; x < 44; x++) {
      const d = Math.abs(x - 27);
      const peak = Math.max(0, 7 - Math.floor(d * 0.42));
      for (let h = 0; h < peak; h++) {
        const y = floorY - h;
        this.grid[y * w + x] = MAT.SAND;
      }
    }
    for (let x = w - 44; x < w - 10; x++) {
      const d = Math.abs(x - (w - 27));
      const peak = Math.max(0, 6 - Math.floor(d * 0.4));
      for (let h = 0; h < peak; h++) {
        const y = floorY - h;
        this.grid[y * w + x] = MAT.SAND;
      }
    }
  }

  private setCell(idx: number, mat: MaterialId, lifeVal = 0, tempVal = 0): void {
    this.grid[idx] = mat;
    this.life[idx] = lifeVal;
    this.temp[idx] = tempVal;
    this.variant[idx] = this.rand() & 7;
    this.charge[idx] = 0;
  }

  private swap(a: number, b: number, stamp: number): void {
    const g = this.grid;
    const l = this.life;
    const t = this.temp;
    const v = this.variant;
    const c = this.charge;

    const tg = g[a]; g[a] = g[b]; g[b] = tg;
    const tl = l[a]; l[a] = l[b]; l[b] = tl;
    const tt = t[a]; t[a] = t[b]; t[b] = tt;
    const tv = v[a]; v[a] = v[b]; v[b] = tv;
    const tc = c[a]; c[a] = c[b]; c[b] = tc;

    this.updated[a] = stamp;
    this.updated[b] = stamp;
  }

  /**
   * Paints a circular brush stroke (with Bresenham line interpolation) for the given tool.
   */
  public paintLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    toolId: ToolId,
    radius: number
  ): void {
    if (toolId === 'lightning') {
      this.spawnLightningBolt(x1, y1, radius);
      return;
    }

    let cx = x0 | 0;
    let cy = y0 | 0;
    const tx = x1 | 0;
    const ty = y1 | 0;
    const dx = Math.abs(tx - cx);
    const dy = Math.abs(ty - cy);
    const sx = cx < tx ? 1 : -1;
    const sy = cy < ty ? 1 : -1;
    let err = dx - dy;

    let steps = 0;
    while (steps < 256) {
      this.paintCircle(cx, cy, toolId, radius);
      if (cx === tx && cy === ty) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
      steps++;
    }
  }

  public paintCircle(cx: number, cy: number, toolId: ToolId, radius: number): void {
    const tool = TOOL_BY_ID[toolId];
    if (!tool) return;

    const mat = tool.material;
    const isHotWater = toolId === 'hot_water';
    const w = this.width;
    const h = this.height;
    const r = Math.max(1, radius | 0);
    // radius=1 -> exact single cell (loop 0..0); radius>=2 -> crisp disk of radius r-1
    const span = r === 1 ? 0 : r - 1;
    const r2 = span === 0 ? 0 : (span + 0.35) * (span + 0.35);

    const isSpray =
      mat === MAT.SAND ||
      mat === MAT.WATER ||
      mat === MAT.FIRE ||
      mat === MAT.SEED ||
      mat === MAT.GROUNDS ||
      mat === MAT.MILK;

    for (let dy = -span; dy <= span; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h - 2) continue;
      const rowOff = y * w;
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const x = cx + dx;
        if (x < 0 || x >= w) continue;

        const idx = rowOff + x;
        const cur = this.grid[idx];

        if (mat === MAT.EMPTY) {
          if (cur !== MAT.STONE) {
            this.setCell(idx, MAT.EMPTY, 0, 0);
          }
          continue;
        }

        if (isSpray) {
          const density =
            r === 1 ? 100
            : mat === MAT.SEED ? 22
            : mat === MAT.FIRE ? 55
            : mat === MAT.GROUNDS ? 62
            : 68;
          if (density < 100 && this.randRange(100) >= density) continue;

          if (mat === MAT.FIRE) {
            if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
              this.setCell(idx, MAT.FIRE, 24 + this.randRange(26), 220);
            } else if (cur === MAT.WOOD || cur === MAT.GRASS) {
              this.setCell(idx, MAT.EMBER, 55 + this.randRange(50), 210);
            } else if (cur === MAT.ICE) {
              this.setCell(idx, MAT.WATER, 0, 30);
            }
          } else if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
            const initLife = mat === MAT.GROUNDS ? 180 : mat === MAT.SEED ? 1 : 0;
            const initTemp = isHotWater ? 175 : 0;
            this.setCell(idx, mat, initLife, initTemp);
          }
        } else {
          // Solid materials (wood, metal, ice, filter) overwrite empty/gas/liquid
          if (cur !== MAT.STONE) {
            this.setCell(idx, mat, 0, 0);
          }
        }
      }
    }
  }

  public spawnLightningBolt(targetX: number, targetY: number, radius = 3): void {
    const w = this.width;
    const h = this.height;
    const tx = Math.max(1, Math.min(w - 2, targetX | 0));
    const ty = Math.max(1, Math.min(h - 3, targetY | 0));

    const targetIdx = ty * w + tx;
    const targetMat = this.grid[targetIdx];
    if (targetMat === MAT.METAL || targetMat === MAT.WATER || targetMat === MAT.COFFEE) {
      this.conductElectricity(tx, ty);
    }

    let x = Math.max(1, Math.min(w - 2, tx + (this.randRange(9) - 4)));
    const startY = Math.max(1, ty - (12 + Math.min(6, radius) * 4));
    let y = startY;

    while (y <= ty) {
      const idx = y * w + x;
      const cur = this.grid[idx];
      if (cur === MAT.METAL || cur === MAT.WATER || cur === MAT.COFFEE) {
        this.conductElectricity(x, y);
        break;
      }
      if (cur === MAT.WOOD || cur === MAT.GRASS) {
        this.setCell(idx, MAT.EMBER, 60 + this.randRange(40), 200);
        this.events.fire++;
      } else if (cur === MAT.ICE) {
        this.setCell(idx, MAT.WATER, 0, 40);
      } else if (cur !== MAT.STONE) {
        this.setCell(idx, MAT.SPARK, 7 + this.randRange(6), 160);
      }

      const pull = x < tx ? 1 : x > tx ? -1 : 0;
      const jitter = this.randRange(3) - 1;
      x = Math.max(1, Math.min(w - 2, x + (this.randRange(100) < 60 ? pull : jitter)));
      y++;
    }

    const burst = Math.max(2, Math.min(7, radius));
    for (let dy = -burst; dy <= burst; dy++) {
      const by = ty + dy;
      if (by < 1 || by >= h - 2) continue;
      for (let dx = -burst; dx <= burst; dx++) {
        const bx = tx + dx;
        if (bx < 1 || bx >= w - 1) continue;
        if (dx * dx + dy * dy > burst * burst) continue;
        const bIdx = by * w + bx;
        const m = this.grid[bIdx];
        if (m === MAT.METAL || m === MAT.WATER || m === MAT.COFFEE) {
          this.conductElectricity(bx, by);
        } else if (m === MAT.EMPTY && this.randRange(100) < 40) {
          this.setCell(bIdx, MAT.SPARK, 5 + this.randRange(6), 120);
        }
      }
    }

    this.events.spark += 3;
  }

  private conductElectricity(startX: number, startY: number): void {
    const w = this.width;
    const h = this.height;
    const grid = this.grid;
    const charge = this.charge;
    const queue = this.condQueue;

    const startIdx = startY * w + startX;
    if (charge[startIdx] > 0) return;

    let head = 0;
    let tail = 0;
    queue[tail++] = startIdx;
    charge[startIdx] = 12;

    const maxNodes = grid[startIdx] === MAT.METAL ? 170 : 75;
    let visited = 0;

    while (head < tail && visited < maxNodes) {
      const idx = queue[head++];
      visited++;
      const mat = grid[idx];
      const cx = idx % w;
      const cy = (idx - cx) / w;

      if ((mat === MAT.WATER || mat === MAT.COFFEE) && cy > 0 && grid[idx - w] === MAT.EMPTY && this.randRange(100) < 45) {
        this.setCell(idx, MAT.STEAM, 45 + this.randRange(45), 140);
        this.events.steam++;
      }

      const nCount = mat === MAT.METAL ? 8 : 4;
      for (let d = 0; d < nCount; d++) {
        let nx = cx;
        let ny = cy;
        if (d === 0) nx++;
        else if (d === 1) nx--;
        else if (d === 2) ny++;
        else if (d === 3) ny--;
        else if (d === 4) { nx++; ny--; }
        else if (d === 5) { nx--; ny--; }
        else if (d === 6) { nx++; ny++; }
        else { nx--; ny++; }

        if (nx < 0 || nx >= w || ny < 0 || ny >= h - 2) continue;
        const nIdx = ny * w + nx;
        const nMat = grid[nIdx];

        if ((nMat === MAT.METAL || nMat === MAT.WATER || nMat === MAT.COFFEE) && charge[nIdx] === 0) {
          charge[nIdx] = 12;
          if (tail < queue.length) {
            queue[tail++] = nIdx;
          }
        } else if (mat === MAT.METAL && (nMat === MAT.WOOD || nMat === MAT.GRASS)) {
          if (this.randRange(100) < 28) {
            this.setCell(nIdx, MAT.EMBER, 50 + this.randRange(55), 200);
            this.events.fire++;
          }
        } else if (mat === MAT.METAL && nMat === MAT.EMPTY && this.randRange(100) < 12) {
          this.setCell(nIdx, MAT.SPARK, 4 + this.randRange(4), 120);
        }
      }
    }

    if (visited > 0) this.events.spark += Math.min(4, Math.ceil(visited / 20));
  }

  public step(attractMode: boolean): StepEvents {
    this.tick++;
    const stamp = (this.tick & 254) + 1;
    this.events.fire = 0;
    this.events.spark = 0;
    this.events.steam = 0;
    this.events.plant = 0;
    this.events.regrow = 0;

    if (attractMode) {
      this.stepAttractMode();
    }

    const w = this.width;
    const h = this.height;
    const grid = this.grid;
    const charge = this.charge;
    const updated = this.updated;
    const regrowFlash = this.regrowFlash;

    for (let i = 0; i < this.size; i++) {
      if (charge[i] > 0) charge[i]--;
      if (regrowFlash[i] > 0) regrowFlash[i]--;
    }

    const leftToRight = (this.tick & 1) === 0;

    for (let y = h - 3; y >= 0; y--) {
      const rowOff = y * w;
      for (let xi = 0; xi < w; xi++) {
        const x = leftToRight ? xi : w - 1 - xi;
        const idx = rowOff + x;
        if (updated[idx] === stamp) continue;

        const mat = grid[idx];
        if (mat === MAT.EMPTY || mat === MAT.STONE || mat === MAT.FILTER) continue;

        switch (mat) {
          case MAT.SAND:
            this.updateSand(x, y, idx, stamp, false);
            break;
          case MAT.WET_SAND:
            this.updateSand(x, y, idx, stamp, true);
            break;
          case MAT.GROUNDS:
            this.updateGrounds(x, y, idx, stamp, false);
            break;
          case MAT.SPENT_GROUNDS:
            this.updateGrounds(x, y, idx, stamp, true);
            break;
          case MAT.ASH:
            this.updateAsh(x, y, idx, stamp);
            break;
          case MAT.SEED:
            this.updateSeed(x, y, idx, stamp);
            break;
          case MAT.WATER:
          case MAT.COFFEE:
          case MAT.MILK:
          case MAT.LATTE:
            this.updateLiquid(x, y, idx, stamp, mat);
            break;
          case MAT.METAL:
            this.updateMetalHeat(x, y, idx);
            break;
          case MAT.FIRE:
            this.updateFire(x, y, idx, stamp);
            break;
          case MAT.EMBER:
            this.updateEmber(x, y, idx, stamp);
            break;
          case MAT.SMOKE:
            this.updateSmoke(x, y, idx, stamp);
            break;
          case MAT.STEAM:
            this.updateSteam(x, y, idx, stamp);
            break;
          case MAT.SPARK:
            this.updateSpark(x, y, idx, stamp);
            break;
          case MAT.ICE:
            this.updateIce(x, y, idx);
            break;
          case MAT.GRASS:
            this.updateGrass(x, y, idx, stamp);
            break;
          default:
            break;
        }
      }
    }

    this.stepLogoRegrowth();
    return this.events;
  }

  private isLiquid(mat: number): boolean {
    return mat === MAT.WATER || mat === MAT.COFFEE || mat === MAT.MILK || mat === MAT.LATTE;
  }

  private updateMetalHeat(x: number, y: number, idx: number): void {
    if ((this.tick & 3) !== 0) return;
    const w = this.width;
    const grid = this.grid;
    const temp = this.temp;

    let t = temp[idx];
    const nbs = [
      y > 0 ? idx - w : -1,
      idx + w,
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const n = nbs[k];
      if (n < 0 || n >= this.size) continue;
      const m = grid[n];
      if (m === MAT.FIRE || m === MAT.EMBER || m === MAT.LAVA) {
        t = Math.min(240, t + 28);
      } else if (m === MAT.METAL && temp[n] > t + 6) {
        t = Math.min(240, t + ((temp[n] - t) >> 2));
      } else if (this.isLiquid(m) && t > 50) {
        // Heated metal warms adjacent water/coffee!
        temp[n] = Math.min(235, temp[n] + Math.max(4, (t - 40) >> 3));
      }
    }
    if (t > 0) t = Math.max(0, t - 2);
    temp[idx] = t;
  }

  private updateGrounds(x: number, y: number, idx: number, stamp: number, _spent: boolean): void {
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    // Grounds NEVER pass through FILTER
    if (belowMat === MAT.FILTER) return;

    // Fall into empty/gas
    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM || belowMat === MAT.FIRE) {
      this.swap(idx, below, stamp);
      return;
    }

    // Sink slowly in water / coffee / milk / latte
    if (this.isLiquid(belowMat)) {
      if (this.randRange(100) < 42) {
        this.swap(idx, below, stamp);
      }
      return;
    }

    // Pile diagonally (never through filter)
    const dir = (this.rand() & 1) ? 1 : -1;
    const x1 = x + dir;
    const x2 = x - dir;
    if (x1 >= 0 && x1 < w) {
      const m1 = grid[below + dir];
      if (m1 === MAT.EMPTY || (this.isLiquid(m1) && this.randRange(100) < 35)) {
        this.swap(idx, below + dir, stamp);
        return;
      }
    }
    if (x2 >= 0 && x2 < w) {
      const m2 = grid[below - dir];
      if (m2 === MAT.EMPTY || (this.isLiquid(m2) && this.randRange(100) < 35)) {
        this.swap(idx, below - dir, stamp);
      }
    }
  }

  private updateSand(x: number, y: number, idx: number, stamp: number, wet: boolean): void {
    const w = this.width;
    const grid = this.grid;

    if (!wet) {
      if (
        (y > 0 && grid[idx - w] === MAT.WATER) ||
        (x > 0 && grid[idx - 1] === MAT.WATER) ||
        (x < w - 1 && grid[idx + 1] === MAT.WATER) ||
        grid[idx + w] === MAT.WATER
      ) {
        grid[idx] = MAT.WET_SAND;
        wet = true;
      }
    }

    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.FILTER) return;

    if (
      belowMat === MAT.EMPTY ||
      this.isLiquid(belowMat) ||
      belowMat === MAT.SMOKE ||
      belowMat === MAT.STEAM ||
      belowMat === MAT.FIRE
    ) {
      this.swap(idx, below, stamp);
      return;
    }

    if (wet && this.randRange(100) < 65) return;

    const dir = (this.rand() & 1) ? 1 : -1;
    const x1 = x + dir;
    const x2 = x - dir;

    if (x1 >= 0 && x1 < w) {
      const d1 = below + dir;
      const m1 = grid[d1];
      if (m1 === MAT.EMPTY || this.isLiquid(m1) || m1 === MAT.SMOKE || m1 === MAT.STEAM) {
        this.swap(idx, d1, stamp);
        return;
      }
    }
    if (x2 >= 0 && x2 < w) {
      const d2 = below - dir;
      const m2 = grid[d2];
      if (m2 === MAT.EMPTY || this.isLiquid(m2) || m2 === MAT.SMOKE || m2 === MAT.STEAM) {
        this.swap(idx, d2, stamp);
      }
    }
  }

  private updateAsh(x: number, _y: number, idx: number, stamp: number): void {
    if (this.randRange(100) < 42) return;
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.FILTER) return;

    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      const drift = this.randRange(3) - 1;
      const nx = x + drift;
      if (nx >= 0 && nx < w && grid[below + drift] === MAT.EMPTY) {
        this.swap(idx, below + drift, stamp);
      } else {
        this.swap(idx, below, stamp);
      }
      return;
    }

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
    } else if (x - dir >= 0 && x - dir < w && grid[below - dir] === MAT.EMPTY) {
      this.swap(idx, below - dir, stamp);
    }
  }

  private updateSeed(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.FILTER) return;

    if (belowMat === MAT.EMPTY || this.isLiquid(belowMat) || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      this.swap(idx, below, stamp);
      return;
    }

    const goodSoil =
      belowMat === MAT.SAND ||
      belowMat === MAT.WET_SAND ||
      belowMat === MAT.GRASS ||
      belowMat === MAT.WOOD ||
      belowMat === MAT.GROUNDS ||
      belowMat === MAT.SPENT_GROUNDS;

    if (goodSoil) {
      const hasWater =
        belowMat === MAT.WET_SAND ||
        (y > 0 && grid[idx - w] === MAT.WATER) ||
        (x > 0 && (grid[idx - 1] === MAT.WATER || grid[idx - 1] === MAT.WET_SAND)) ||
        (x < w - 1 && (grid[idx + 1] === MAT.WATER || grid[idx + 1] === MAT.WET_SAND));

      if (hasWater) {
        this.setCell(idx, MAT.GRASS, 4 + this.randRange(7), 0);
        this.events.plant++;
        return;
      }
    }

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
    }
  }

  private updateGrass(x: number, y: number, idx: number, stamp: number): void {
    const energy = this.life[idx];
    if (energy <= 0 || y <= 2) return;
    if (this.randRange(100) >= 14) return;

    const w = this.width;
    const grid = this.grid;
    const drift = this.randRange(100) < 65 ? 0 : (this.rand() & 1 ? 1 : -1);
    const nx = x + drift;
    if (nx < 1 || nx >= w - 1) return;
    const target = (y - 1) * w + nx;
    const tMat = grid[target];

    if (tMat === MAT.EMPTY || tMat === MAT.WATER) {
      this.setCell(target, MAT.GRASS, energy - 1, 0);
      this.life[idx] = 0;
      this.updated[target] = stamp;
      this.events.plant++;
    } else {
      this.life[idx] = 0;
    }
  }

  /**
   * Unified liquid physics + temperature + coffee extraction + dilution + latte blending + filter drip.
   */
  private updateLiquid(x: number, y: number, idx: number, stamp: number, mat: MaterialId): void {
    const w = this.width;
    const h = this.height;
    const grid = this.grid;
    const life = this.life;
    const temp = this.temp;

    // 1. Temperature dynamics: cool gently, emit steam wisps when hot, boil if very hot
    let t = temp[idx];
    if (t > 0) {
      if ((this.tick & 7) === 0) t--;
      if (t >= 220) {
        this.setCell(idx, MAT.STEAM, 50 + this.randRange(45), 140);
        this.events.steam++;
        return;
      }
      if (t > 100 && y > 0 && grid[idx - w] === MAT.EMPTY && this.randRange(1000) < 12) {
        this.setCell(idx - w, MAT.STEAM, 24 + this.randRange(26), 90);
        this.updated[idx - w] = stamp;
        t = Math.max(0, t - 6);
      }
      temp[idx] = t;
    }

    // 2. Chemistry with 4-neighbors: extraction, dilution, milk blending, heat transfer
    const nbs = [
      y > 0 ? idx - w : -1,
      idx + w,
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = nbs[k];
      if (nIdx < 0 || nIdx >= this.size) continue;
      const nMat = grid[nIdx];

      if (nMat === MAT.FIRE || nMat === MAT.EMBER) {
        // Heat up, or boil to steam if fire directly below/adjacent
        if (nMat === MAT.FIRE) {
          this.setCell(nIdx, MAT.STEAM, 40 + this.randRange(35), 140);
          temp[idx] = Math.min(235, temp[idx] + 75);
          this.events.steam++;
        } else {
          temp[idx] = Math.min(235, temp[idx] + 24);
        }
        continue;
      }

      if (nMat === MAT.GROUNDS && (mat === MAT.WATER || mat === MAT.COFFEE)) {
        // Coffee extraction! Hot water extracts ~4x faster than cold water.
        const solubles = life[nIdx];
        if (solubles > 12) {
          const hot = temp[idx] > 65;
          const warm = temp[idx] > 25;
          const chance = hot ? 58 : warm ? 28 : 11;
          if (this.randRange(100) < chance) {
            const gain = hot ? 16 : warm ? 8 : 3;
            const cost = hot ? 6 : warm ? 3 : 1;
            if (mat === MAT.WATER) {
              grid[idx] = MAT.COFFEE;
              life[idx] = Math.min(255, gain * 2);
              mat = MAT.COFFEE;
            } else {
              life[idx] = Math.min(255, life[idx] + gain);
            }
            const nextSol = solubles > cost ? solubles - cost : 0;
            life[nIdx] = nextSol;
            if (nextSol <= 12) {
              grid[nIdx] = MAT.SPENT_GROUNDS;
              life[nIdx] = 0;
            }
          }
        }
        continue;
      }

      if (mat === MAT.COFFEE && nMat === MAT.WATER) {
        // Dilution: coffee mixes with clear water
        if (this.randRange(100) < 30 && life[idx] > 14) {
          const half = life[idx] >> 1;
          life[idx] = half;
          grid[nIdx] = MAT.COFFEE;
          life[nIdx] = half;
          const avgT = (temp[idx] + temp[nIdx]) >> 1;
          temp[idx] = avgT;
          temp[nIdx] = avgT;
        }
        continue;
      }

      if (mat === MAT.COFFEE && nMat === MAT.COFFEE) {
        // Smooth strength & temperature diffusion inside brewed pool
        const diff = life[idx] - life[nIdx];
        if (diff > 12 && this.randRange(100) < 35) {
          const step = diff >> 2;
          life[idx] -= step;
          life[nIdx] += step;
        }
        if (temp[idx] > temp[nIdx] + 10) {
          const tStep = (temp[idx] - temp[nIdx]) >> 2;
          temp[idx] -= tStep;
          temp[nIdx] += tStep;
        }
        continue;
      }

      if (mat === MAT.WATER && nMat === MAT.WATER && temp[idx] > temp[nIdx] + 10) {
        // Heat spreads smoothly through water
        const tStep = (temp[idx] - temp[nIdx]) >> 2;
        temp[idx] -= tStep;
        temp[nIdx] += tStep;
        continue;
      }

      if ((mat === MAT.MILK && nMat === MAT.COFFEE) || (mat === MAT.COFFEE && nMat === MAT.MILK)) {
        // Milk + Coffee -> Latte!
        if (this.randRange(100) < 40) {
          const strength = mat === MAT.COFFEE ? life[idx] : life[nIdx];
          grid[idx] = MAT.LATTE;
          grid[nIdx] = MAT.LATTE;
          life[idx] = strength;
          life[nIdx] = strength;
          mat = MAT.LATTE;
        }
        continue;
      }

      if (mat === MAT.LATTE && nMat === MAT.COFFEE && this.randRange(100) < 18) {
        life[idx] = Math.min(255, (life[idx] + life[nIdx]) >> 1);
      }
    }

    // 3. Movement: fall down, percolate through grounds bed, drip slowly through FILTER, flow sideways
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      this.swap(idx, below, stamp);
      return;
    }

    // Percolate downward through a bed of coffee grounds (hot water percolates faster!)
    if ((belowMat === MAT.GROUNDS || belowMat === MAT.SPENT_GROUNDS) && (mat === MAT.WATER || mat === MAT.COFFEE)) {
      const percChance = temp[idx] > 65 ? 11 : 4;
      if (this.randRange(100) < percChance) {
        this.swap(idx, below, stamp);
        return;
      }
    }

    // Slow drip through FILTER (up to 3 cells thick!)
    if (belowMat === MAT.FILTER) {
      const dripChance =
        mat === MAT.MILK || mat === MAT.LATTE ? 5
        : temp[idx] > 65 ? 14
        : 8;
      if (this.randRange(100) < dripChance) {
        for (let depth = 2; depth <= 4; depth++) {
          const ny = y + depth;
          if (ny >= h - 2) break;
          const outIdx = ny * w + x;
          const outMat = grid[outIdx];
          if (outMat === MAT.FILTER) continue;
          if (outMat === MAT.EMPTY || outMat === MAT.SMOKE || outMat === MAT.STEAM) {
            this.swap(idx, outIdx, stamp);
            return;
          }
          break;
        }
      }
    }

    if (belowMat === MAT.FIRE) {
      this.setCell(below, MAT.STEAM, 40 + this.randRange(35), 140);
      this.setCell(idx, MAT.EMPTY, 0, 0);
      this.events.steam++;
      return;
    }

    // Diagonal down
    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
      return;
    }
    if (x - dir >= 0 && x - dir < w && grid[below - dir] === MAT.EMPTY) {
      this.swap(idx, below - dir, stamp);
      return;
    }

    // Horizontal flow (dispersion up to 4 cells)
    const maxFlow = mat === MAT.MILK ? 3 : 4;
    for (let step = 1; step <= maxFlow; step++) {
      const nx = x + dir * step;
      if (nx < 0 || nx >= w) break;
      const nIdx = idx + dir * step;
      const m = grid[nIdx];
      if (m === MAT.EMPTY) {
        this.swap(idx, nIdx, stamp);
        return;
      }
      if (!this.isLiquid(m)) break;
    }
    for (let step = 1; step <= maxFlow; step++) {
      const nx = x - dir * step;
      if (nx < 0 || nx >= w) break;
      const nIdx = idx - dir * step;
      const m = grid[nIdx];
      if (m === MAT.EMPTY) {
        this.swap(idx, nIdx, stamp);
        return;
      }
      if (!this.isLiquid(m)) break;
    }
  }

  private updateFire(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1 || y <= 0) {
      if (this.randRange(100) < 28) {
        this.setCell(idx, MAT.SMOKE, 32 + this.randRange(35), 0);
      } else {
        this.setCell(idx, MAT.EMPTY, 0, 0);
      }
      return;
    }
    life[idx] -= 1 + (this.rand() & 1);

    const neighbors = [
      y > 0 ? idx - w : -1,
      idx + w,
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || nIdx >= this.size) continue;
      const nMat = grid[nIdx];

      if (this.isLiquid(nMat)) {
        // Fire + Water/Coffee/Milk/Latte -> Steam, fire extinguished
        this.setCell(nIdx, MAT.STEAM, 45 + this.randRange(45), 140);
        this.setCell(idx, MAT.EMPTY, 0, 0);
        this.events.steam++;
        return;
      } else if (nMat === MAT.ICE) {
        this.setCell(nIdx, MAT.WATER, 0, 35);
        this.setCell(idx, MAT.STEAM, 30 + this.randRange(25), 120);
        this.events.steam++;
        return;
      } else if (nMat === MAT.WOOD && this.randRange(100) < 14) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(55), 210);
        this.events.fire++;
      } else if (nMat === MAT.GRASS && this.randRange(100) < 42) {
        this.setCell(nIdx, MAT.EMBER, 22 + this.randRange(24), 200);
        this.events.fire++;
      } else if ((nMat === MAT.GROUNDS || nMat === MAT.SPENT_GROUNDS) && this.randRange(100) < 12) {
        this.setCell(nIdx, MAT.EMBER, 30 + this.randRange(30), 190);
        this.events.fire++;
      } else if (nMat === MAT.WET_SAND && this.randRange(100) < 18) {
        grid[nIdx] = MAT.SAND;
        this.setCell(idx, MAT.STEAM, 32 + this.randRange(25), 110);
        this.events.steam++;
        return;
      }
    }

    const drift = this.randRange(3) - 1;
    const nx = x + drift;
    if (y > 0 && nx >= 0 && nx < w) {
      const up = (y - 1) * w + nx;
      if (grid[up] === MAT.EMPTY || grid[up] === MAT.SMOKE) {
        this.swap(idx, up, stamp);
      }
    }
  }

  private updateEmber(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1) {
      if (this.randRange(100) < 55) {
        this.setCell(idx, MAT.ASH, 0, 0);
      } else {
        this.setCell(idx, MAT.EMPTY, 0, 0);
      }
      return;
    }
    life[idx]--;

    if (y > 0 && grid[idx - w] === MAT.EMPTY) {
      const roll = this.randRange(100);
      if (roll < 28) {
        this.setCell(idx - w, MAT.FIRE, 18 + this.randRange(20), 210);
        this.updated[idx - w] = stamp;
        this.events.fire++;
      } else if (roll < 36) {
        this.setCell(idx - w, MAT.SMOKE, 35 + this.randRange(40), 0);
        this.updated[idx - w] = stamp;
      }
    }

    const nIdx =
      this.randRange(4) === 0 ? (y > 0 ? idx - w : -1)
      : this.randRange(3) === 0 ? idx + w
      : this.randRange(2) === 0 ? (x > 0 ? idx - 1 : -1)
      : (x < w - 1 ? idx + 1 : -1);

    if (nIdx >= 0 && nIdx < this.size) {
      const nMat = grid[nIdx];
      if (this.isLiquid(nMat)) {
        this.setCell(idx, MAT.ASH, 0, 0);
        this.setCell(nIdx, MAT.STEAM, 40 + this.randRange(40), 140);
        this.events.steam++;
      } else if (nMat === MAT.WOOD && this.randRange(100) < 9) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(60), 210);
        this.events.fire++;
      } else if (nMat === MAT.GRASS && this.randRange(100) < 35) {
        this.setCell(nIdx, MAT.EMBER, 20 + this.randRange(24), 200);
        this.events.fire++;
      } else if (nMat === MAT.ICE && this.randRange(100) < 25) {
        this.setCell(nIdx, MAT.WATER, 0, 35);
      }
    }
  }

  private updateSmoke(x: number, y: number, idx: number, stamp: number): void {
    const life = this.life;
    if (life[idx] <= 1 || y <= 0) {
      this.setCell(idx, MAT.EMPTY, 0, 0);
      return;
    }
    life[idx]--;
    if (this.randRange(100) < 35) return;

    const w = this.width;
    const drift = this.randRange(3) - 1;
    const nx = x + drift;
    if (nx >= 0 && nx < w) {
      const up = (y - 1) * w + nx;
      if (this.grid[up] === MAT.EMPTY) {
        this.swap(idx, up, stamp);
      }
    }
  }

  private updateSteam(x: number, y: number, idx: number, stamp: number): void {
    const life = this.life;
    if (y <= 4 && this.randRange(100) < 16) {
      this.setCell(idx, MAT.WATER, 0, 20);
      return;
    }
    if (life[idx] <= 1) {
      if (y < this.height * 0.45 && this.randRange(100) < 42) {
        this.setCell(idx, MAT.WATER, 0, 15);
      } else {
        this.setCell(idx, MAT.EMPTY, 0, 0);
      }
      return;
    }
    life[idx]--;

    const w = this.width;
    const drift = this.randRange(3) - 1;
    const nx = x + drift;
    if (y > 0 && nx >= 0 && nx < w) {
      const up = (y - 1) * w + nx;
      if (this.grid[up] === MAT.EMPTY || this.grid[up] === MAT.SMOKE) {
        this.swap(idx, up, stamp);
        return;
      }
    }
    if (nx >= 0 && nx < w && this.grid[idx + drift] === MAT.EMPTY) {
      this.swap(idx, idx + drift, stamp);
    }
  }

  private updateSpark(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1) {
      this.setCell(idx, MAT.EMPTY, 0, 0);
      return;
    }
    life[idx]--;

    const dx = this.randRange(3) - 1;
    const dy = this.randRange(100) < 60 ? 1 : (this.randRange(3) - 1);
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= w || ny < 0 || ny >= this.height - 2) {
      this.setCell(idx, MAT.EMPTY, 0, 0);
      return;
    }

    const nIdx = ny * w + nx;
    const nMat = grid[nIdx];
    if (nMat === MAT.METAL || nMat === MAT.WATER || nMat === MAT.COFFEE) {
      this.conductElectricity(nx, ny);
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.WOOD || nMat === MAT.GRASS) {
      if (this.randRange(100) < 55) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(45), 200);
        this.events.fire++;
      }
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.EMPTY) {
      this.swap(idx, nIdx, stamp);
    }
  }

  private updateIce(x: number, y: number, idx: number): void {
    if ((this.tick & 3) !== 0) return;
    const w = this.width;
    const grid = this.grid;
    const check = [
      y > 0 ? idx - w : -1,
      idx + w,
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const n = check[k];
      if (n < 0 || n >= this.size) continue;
      const m = grid[n];
      if (m === MAT.FIRE || m === MAT.EMBER || m === MAT.LAVA || (this.isLiquid(m) && this.temp[n] > 90)) {
        if (this.randRange(100) < 35) {
          this.setCell(idx, MAT.WATER, 0, 10);
          return;
        }
      }
    }
  }

  private stepLogoRegrowth(): void {
    const w = this.width;
    const grid = this.grid;
    const regrow = this.regrow;
    const { home, homeIndices } = this.logo;

    for (let k = 0; k < homeIndices.length; k++) {
      const idx = homeIndices[k];
      const desired = home[idx];
      const cur = grid[idx];

      if (cur === desired) {
        regrow[idx] = 0;
        continue;
      }

      if (cur === MAT.EMBER || cur === MAT.FIRE) {
        regrow[idx] = 0;
        continue;
      }

      const nearFire =
        grid[idx - w] === MAT.FIRE ||
        grid[idx - w] === MAT.EMBER ||
        grid[idx + w] === MAT.FIRE ||
        grid[idx + w] === MAT.EMBER ||
        grid[idx - 1] === MAT.FIRE ||
        grid[idx + 1] === MAT.FIRE;

      if (nearFire) continue;

      if (regrow[idx] === 0) {
        regrow[idx] = 240 + this.randRange(300);
        continue;
      }

      const hasIntactNeighbor =
        grid[idx - 1] === desired ||
        grid[idx + 1] === desired ||
        grid[idx - w] === desired ||
        grid[idx + w] === desired;

      const dec = hasIntactNeighbor ? 2 : 1;
      if (regrow[idx] <= dec) {
        this.setCell(idx, desired as MaterialId, 0, 0);
        this.regrowFlash[idx] = 14;
        regrow[idx] = 0;
        this.events.regrow++;
      } else {
        regrow[idx] -= dec;
      }
    }
  }

  private stepAttractMode(): void {
    const w = this.width;
    const { x0, x1, y0, barY } = this.logo.bounds;

    if (this.tick % 10 === 0) {
      const leftSide = (this.rand() & 1) === 0;
      const rx = leftSide ? 12 + this.randRange(26) : w - 38 + this.randRange(26);
      const idx = 2 * w + rx;
      if (this.grid[idx] === MAT.EMPTY) {
        const dropMat = this.randRange(100) < 75 ? MAT.SAND : MAT.WATER;
        this.setCell(idx, dropMat, 0, 0);
      }
    }

    if (this.attractCooldown > 0) {
      this.attractCooldown--;
      return;
    }

    const phase = this.attractPhase % 4;
    this.attractPhase++;
    this.attractCooldown = 270;

    if (phase === 0) {
      this.spawnLightningBolt(x0 + 6, barY, 3);
    } else if (phase === 1) {
      const gx = 20 + this.randRange(16);
      this.paintCircle(gx, 16, 'water', 5);
      this.paintCircle(gx, 22, 'seed', 3);
    } else if (phase === 2) {
      const fx = Math.floor((x0 + x1) * 0.5) + (this.randRange(24) - 12);
      this.paintCircle(fx, y0 + 12, 'fire', 4);
    } else {
      this.spawnLightningBolt(x1 - 6, barY, 3);
    }
  }
}
