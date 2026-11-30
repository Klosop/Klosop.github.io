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
  private attractCooldown = 95; // First scripted event ~1.5s after mount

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

    // Seed small starter dunes on the bottom edges so the scene has immediate grounding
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
        const idx = y * w + x;
        this.grid[idx] = MAT.SAND;
      }
    }
    for (let x = w - 44; x < w - 10; x++) {
      const d = Math.abs(x - (w - 27));
      const peak = Math.max(0, 6 - Math.floor(d * 0.4));
      for (let h = 0; h < peak; h++) {
        const y = floorY - h;
        const idx = y * w + x;
        this.grid[idx] = MAT.SAND;
      }
    }
  }

  private setCell(idx: number, mat: MaterialId, lifeVal = 0): void {
    this.grid[idx] = mat;
    this.life[idx] = lifeVal;
    this.variant[idx] = this.rand() & 7;
    this.charge[idx] = 0;
  }

  private swap(a: number, b: number, stamp: number): void {
    const g = this.grid;
    const l = this.life;
    const v = this.variant;
    const c = this.charge;

    const tg = g[a]; g[a] = g[b]; g[b] = tg;
    const tl = l[a]; l[a] = l[b]; l[b] = tl;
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
    const w = this.width;
    const h = this.height;
    const r = Math.max(1, radius | 0);
    const r2 = r * r;
    const isSpray =
      mat === MAT.SAND ||
      mat === MAT.WATER ||
      mat === MAT.FIRE ||
      mat === MAT.SEED;

    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h - 2) continue;
      const rowOff = y * w;
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const x = cx + dx;
        if (x < 0 || x >= w) continue;

        const idx = rowOff + x;
        const cur = this.grid[idx];

        if (mat === MAT.EMPTY) {
          // Eraser clears anything except bedrock stone
          if (cur !== MAT.STONE) {
            this.setCell(idx, MAT.EMPTY, 0);
          }
          continue;
        }

        if (isSpray) {
          // Organic spray density for powders/liquids/fire
          const density = mat === MAT.SEED ? 22 : mat === MAT.FIRE ? 55 : 65;
          if (r > 1 && this.randRange(100) >= density) continue;

          if (mat === MAT.FIRE) {
            if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
              this.setCell(idx, MAT.FIRE, 24 + this.randRange(26));
            } else if (cur === MAT.WOOD || cur === MAT.GRASS) {
              this.setCell(idx, MAT.EMBER, 55 + this.randRange(50));
            } else if (cur === MAT.ICE) {
              this.setCell(idx, MAT.WATER, 0);
            }
          } else if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
            this.setCell(idx, mat, mat === MAT.SEED ? 1 : 0);
          }
        } else {
          // Solid materials (wood, metal, ice) overwrite empty/gas/liquid
          if (cur !== MAT.STONE) {
            this.setCell(idx, mat, 0);
          }
        }
      }
    }
  }

  /**
   * Fires a jagged lightning bolt from slightly above (or directly into) the target cell,
   * triggering instant conduction through any METAL or WATER it touches.
   */
  public spawnLightningBolt(targetX: number, targetY: number, radius = 3): void {
    const w = this.width;
    const h = this.height;
    const tx = Math.max(1, Math.min(w - 2, targetX | 0));
    const ty = Math.max(1, Math.min(h - 3, targetY | 0));

    // If clicking directly on metal or water, conduct right away
    const targetIdx = ty * w + tx;
    const targetMat = this.grid[targetIdx];
    if (targetMat === MAT.METAL || targetMat === MAT.WATER) {
      this.conductElectricity(tx, ty);
    }

    // Draw a short jagged arc downward into (tx, ty)
    let x = Math.max(1, Math.min(w - 2, tx + (this.randRange(9) - 4)));
    const startY = Math.max(1, ty - (12 + radius * 4));
    let y = startY;

    while (y <= ty) {
      const idx = y * w + x;
      const cur = this.grid[idx];
      if (cur === MAT.METAL || cur === MAT.WATER) {
        this.conductElectricity(x, y);
        break;
      }
      if (cur === MAT.WOOD || cur === MAT.GRASS) {
        this.setCell(idx, MAT.EMBER, 60 + this.randRange(40));
        this.events.fire++;
      } else if (cur === MAT.ICE) {
        this.setCell(idx, MAT.WATER, 0);
      } else if (cur !== MAT.STONE) {
        this.setCell(idx, MAT.SPARK, 7 + this.randRange(6));
      }

      // Bias walk toward tx
      const pull = x < tx ? 1 : x > tx ? -1 : 0;
      const jitter = this.randRange(3) - 1;
      x = Math.max(1, Math.min(w - 2, x + (this.randRange(100) < 60 ? pull : jitter)));
      y++;
    }

    // Local spark burst at impact
    const burst = Math.max(2, radius);
    for (let dy = -burst; dy <= burst; dy++) {
      const by = ty + dy;
      if (by < 1 || by >= h - 2) continue;
      for (let dx = -burst; dx <= burst; dx++) {
        const bx = tx + dx;
        if (bx < 1 || bx >= w - 1) continue;
        if (dx * dx + dy * dy > burst * burst) continue;
        const bIdx = by * w + bx;
        const m = this.grid[bIdx];
        if (m === MAT.METAL || m === MAT.WATER) {
          this.conductElectricity(bx, by);
        } else if (m === MAT.EMPTY && this.randRange(100) < 40) {
          this.setCell(bIdx, MAT.SPARK, 5 + this.randRange(6));
        }
      }
    }

    this.events.spark += 3;
  }

  /**
   * Bounded BFS electrical conduction through METAL and WATER.
   * Electrified metal ignites adjacent wood/grass; electrified surface water boils to steam.
   */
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

      // Surface water electrified -> turns to steam
      if (mat === MAT.WATER && cy > 0 && grid[idx - w] === MAT.EMPTY && this.randRange(100) < 45) {
        this.setCell(idx, MAT.STEAM, 45 + this.randRange(45));
        this.events.steam++;
      }

      // Check 4-neighbors (+ diagonals for metal bridges)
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

        if ((nMat === MAT.METAL || nMat === MAT.WATER) && charge[nIdx] === 0) {
          charge[nIdx] = 12;
          if (tail < queue.length) {
            queue[tail++] = nIdx;
          }
        } else if (mat === MAT.METAL && (nMat === MAT.WOOD || nMat === MAT.GRASS)) {
          // Electrified metal ignites adjacent wood/grass!
          if (this.randRange(100) < 28) {
            this.setCell(nIdx, MAT.EMBER, 50 + this.randRange(55));
            this.events.fire++;
          }
        } else if (mat === MAT.METAL && nMat === MAT.EMPTY && this.randRange(100) < 12) {
          this.setCell(nIdx, MAT.SPARK, 4 + this.randRange(4));
        }
      }
    }

    if (visited > 0) this.events.spark += Math.min(4, Math.ceil(visited / 20));
  }

  /**
   * Advances simulation by 1 fixed tick.
   */
  public step(attractMode: boolean): StepEvents {
    this.tick++;
    const stamp = (this.tick & 254) + 1; // 1..255 non-zero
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
    const life = this.life;
    const charge = this.charge;
    const updated = this.updated;
    const regrowFlash = this.regrowFlash;

    // Decay electrical charges and regrow shimmer
    for (let i = 0; i < this.size; i++) {
      if (charge[i] > 0) charge[i]--;
      if (regrowFlash[i] > 0) regrowFlash[i]--;
    }

    const leftToRight = (this.tick & 1) === 0;

    // Bottom-to-top scan for gravity & chemistry (excluding bottom 2 stone rows)
    for (let y = h - 3; y >= 0; y--) {
      const rowOff = y * w;
      for (let xi = 0; xi < w; xi++) {
        const x = leftToRight ? xi : w - 1 - xi;
        const idx = rowOff + x;
        if (updated[idx] === stamp) continue;

        const mat = grid[idx];
        if (mat === MAT.EMPTY || mat === MAT.STONE) continue;

        switch (mat) {
          case MAT.SAND:
            this.updateSand(x, y, idx, stamp, false);
            break;
          case MAT.WET_SAND:
            this.updateSand(x, y, idx, stamp, true);
            break;
          case MAT.ASH:
            this.updateAsh(x, y, idx, stamp);
            break;
          case MAT.SEED:
            this.updateSeed(x, y, idx, stamp);
            break;
          case MAT.WATER:
            this.updateWater(x, y, idx, stamp);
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

  private updateSand(x: number, y: number, idx: number, stamp: number, wet: boolean): void {
    const w = this.width;
    const grid = this.grid;

    // Dry sand absorbs adjacent water -> wet sand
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

    // Fall straight down (sinks through water & gases)
    if (
      belowMat === MAT.EMPTY ||
      belowMat === MAT.WATER ||
      belowMat === MAT.SMOKE ||
      belowMat === MAT.STEAM ||
      belowMat === MAT.FIRE
    ) {
      this.swap(idx, below, stamp);
      return;
    }

    // Wet sand clumps more (resists diagonal sliding 65% of the time)
    if (wet && this.randRange(100) < 65) return;

    const dir = (this.rand() & 1) ? 1 : -1;
    const x1 = x + dir;
    const x2 = x - dir;

    if (x1 >= 0 && x1 < w) {
      const d1 = below + dir;
      const m1 = grid[d1];
      if (m1 === MAT.EMPTY || m1 === MAT.WATER || m1 === MAT.SMOKE || m1 === MAT.STEAM) {
        this.swap(idx, d1, stamp);
        return;
      }
    }
    if (x2 >= 0 && x2 < w) {
      const d2 = below - dir;
      const m2 = grid[d2];
      if (m2 === MAT.EMPTY || m2 === MAT.WATER || m2 === MAT.SMOKE || m2 === MAT.STEAM) {
        this.swap(idx, d2, stamp);
      }
    }
  }

  private updateAsh(x: number, y: number, idx: number, stamp: number): void {
    // Ash drifts slowly and lightly
    if (this.randRange(100) < 42) return;
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      // Slight horizontal flutter while falling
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

    // Fall like powder
    if (belowMat === MAT.EMPTY || belowMat === MAT.WATER || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      this.swap(idx, below, stamp);
      return;
    }

    // Sprout if resting on sand/wet sand/grass/wood AND touching water or wet sand
    const goodSoil =
      belowMat === MAT.SAND ||
      belowMat === MAT.WET_SAND ||
      belowMat === MAT.GRASS ||
      belowMat === MAT.WOOD;

    if (goodSoil) {
      const hasWater =
        belowMat === MAT.WET_SAND ||
        (y > 0 && grid[idx - w] === MAT.WATER) ||
        (x > 0 && (grid[idx - 1] === MAT.WATER || grid[idx - 1] === MAT.WET_SAND)) ||
        (x < w - 1 && (grid[idx + 1] === MAT.WATER || grid[idx + 1] === MAT.WET_SAND));

      if (hasWater) {
        // Turn into growing grass with upward growth energy in life[]
        this.setCell(idx, MAT.GRASS, 4 + this.randRange(7));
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
    // Grow upward or slightly diagonally
    const drift = this.randRange(100) < 65 ? 0 : (this.rand() & 1 ? 1 : -1);
    const nx = x + drift;
    if (nx < 1 || nx >= w - 1) return;
    const target = (y - 1) * w + nx;
    const tMat = grid[target];

    if (tMat === MAT.EMPTY || tMat === MAT.WATER) {
      this.setCell(target, MAT.GRASS, energy - 1);
      this.life[idx] = 0;
      this.updated[target] = stamp;
      this.events.plant++;
    } else {
      this.life[idx] = 0;
    }
  }

  private updateWater(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    // Fall down
    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      this.swap(idx, below, stamp);
      return;
    }

    // Extinguish fire below -> steam
    if (belowMat === MAT.FIRE) {
      this.setCell(below, MAT.STEAM, 40 + this.randRange(35));
      this.setCell(idx, MAT.EMPTY, 0);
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

    // Horizontal flow (dispersion up to 4 cells so pools level out cleanly)
    const maxFlow = 4;
    for (let step = 1; step <= maxFlow; step++) {
      const nx = x + dir * step;
      if (nx < 0 || nx >= w) break;
      const nIdx = idx + dir * step;
      const m = grid[nIdx];
      if (m === MAT.EMPTY) {
        this.swap(idx, nIdx, stamp);
        return;
      }
      if (m !== MAT.WATER) break;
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
      if (m !== MAT.WATER) break;
    }
  }

  private updateFire(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1 || y <= 0) {
      if (this.randRange(100) < 28) {
        this.setCell(idx, MAT.SMOKE, 32 + this.randRange(35));
      } else {
        this.setCell(idx, MAT.EMPTY, 0);
      }
      return;
    }
    life[idx] -= 1 + (this.rand() & 1);

    // Chemistry with 4-neighbors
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

      if (nMat === MAT.WATER) {
        // Fire + Water -> Steam, fire put out
        this.setCell(nIdx, MAT.STEAM, 45 + this.randRange(45));
        this.setCell(idx, MAT.EMPTY, 0);
        this.events.steam++;
        return;
      } else if (nMat === MAT.ICE) {
        // Fire + Ice -> Water
        this.setCell(nIdx, MAT.WATER, 0);
        this.setCell(idx, MAT.STEAM, 30 + this.randRange(25));
        this.events.steam++;
        return;
      } else if (nMat === MAT.WOOD && this.randRange(100) < 14) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(55));
        this.events.fire++;
      } else if (nMat === MAT.GRASS && this.randRange(100) < 42) {
        this.setCell(nIdx, MAT.EMBER, 22 + this.randRange(24));
        this.events.fire++;
      } else if (nMat === MAT.WET_SAND && this.randRange(100) < 18) {
        grid[nIdx] = MAT.SAND;
        this.setCell(idx, MAT.STEAM, 32 + this.randRange(25));
        this.events.steam++;
        return;
      }
    }

    // Rise with flickering turbulence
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
      // Burned wood/grass turns to ash (or empty so logo doesn't clog)
      if (this.randRange(100) < 55) {
        this.setCell(idx, MAT.ASH, 0);
      } else {
        this.setCell(idx, MAT.EMPTY, 0);
      }
      return;
    }
    life[idx]--;

    // Emit rising flame or smoke above
    if (y > 0 && grid[idx - w] === MAT.EMPTY) {
      const roll = this.randRange(100);
      if (roll < 28) {
        this.setCell(idx - w, MAT.FIRE, 18 + this.randRange(20));
        this.updated[idx - w] = stamp;
        this.events.fire++;
      } else if (roll < 36) {
        this.setCell(idx - w, MAT.SMOKE, 35 + this.randRange(40));
        this.updated[idx - w] = stamp;
      }
    }

    // Spread fire to adjacent wood/grass, melt ice, or get extinguished by water
    const nIdx =
      this.randRange(4) === 0 ? (y > 0 ? idx - w : -1)
      : this.randRange(3) === 0 ? idx + w
      : this.randRange(2) === 0 ? (x > 0 ? idx - 1 : -1)
      : (x < w - 1 ? idx + 1 : -1);

    if (nIdx >= 0 && nIdx < this.size) {
      const nMat = grid[nIdx];
      if (nMat === MAT.WATER) {
        this.setCell(idx, MAT.ASH, 0);
        this.setCell(nIdx, MAT.STEAM, 40 + this.randRange(40));
        this.events.steam++;
      } else if (nMat === MAT.WOOD && this.randRange(100) < 9) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(60));
        this.events.fire++;
      } else if (nMat === MAT.GRASS && this.randRange(100) < 35) {
        this.setCell(nIdx, MAT.EMBER, 20 + this.randRange(24));
        this.events.fire++;
      } else if (nMat === MAT.ICE && this.randRange(100) < 25) {
        this.setCell(nIdx, MAT.WATER, 0);
      }
    }
  }

  private updateSmoke(x: number, y: number, idx: number, stamp: number): void {
    const life = this.life;
    if (life[idx] <= 1 || y <= 0) {
      this.setCell(idx, MAT.EMPTY, 0);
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
    // Condense back into water near the top or when cooled!
    if (y <= 4 && this.randRange(100) < 16) {
      this.setCell(idx, MAT.WATER, 0);
      return;
    }
    if (life[idx] <= 1) {
      if (y < this.height * 0.45 && this.randRange(100) < 42) {
        this.setCell(idx, MAT.WATER, 0);
      } else {
        this.setCell(idx, MAT.EMPTY, 0);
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
    // Drift sideways along ceiling
    if (nx >= 0 && nx < w && this.grid[idx + drift] === MAT.EMPTY) {
      this.swap(idx, idx + drift, stamp);
    }
  }

  private updateSpark(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1) {
      this.setCell(idx, MAT.EMPTY, 0);
      return;
    }
    life[idx]--;

    // Random jagged step
    const dx = this.randRange(3) - 1;
    const dy = this.randRange(100) < 60 ? 1 : (this.randRange(3) - 1);
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= w || ny < 0 || ny >= this.height - 2) {
      this.setCell(idx, MAT.EMPTY, 0);
      return;
    }

    const nIdx = ny * w + nx;
    const nMat = grid[nIdx];
    if (nMat === MAT.METAL || nMat === MAT.WATER) {
      this.conductElectricity(nx, ny);
      this.setCell(idx, MAT.EMPTY, 0);
    } else if (nMat === MAT.WOOD || nMat === MAT.GRASS) {
      if (this.randRange(100) < 55) {
        this.setCell(nIdx, MAT.EMBER, 55 + this.randRange(45));
        this.events.fire++;
      }
      this.setCell(idx, MAT.EMPTY, 0);
    } else if (nMat === MAT.EMPTY) {
      this.swap(idx, nIdx, stamp);
    }
  }

  private updateIce(x: number, y: number, idx: number): void {
    // Ice slowly melts if touching fire, ember, or lava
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
      if (m === MAT.FIRE || m === MAT.EMBER || m === MAT.LAVA) {
        if (this.randRange(100) < 35) {
          this.setCell(idx, MAT.WATER, 0);
          return;
        }
      }
    }
  }

  /**
   * Organically regrows any burned/erased KLOSOP logo cells over ~5-10 seconds.
   * Cells adjacent to already-intact logo cells heal twice as fast so letters sprout back naturally.
   */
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

      // Don't regrow while actively burning
      if (cur === MAT.EMBER || cur === MAT.FIRE) {
        regrow[idx] = 0;
        continue;
      }

      // Wait if directly adjacent to fire/ember
      const nearFire =
        grid[idx - w] === MAT.FIRE ||
        grid[idx - w] === MAT.EMBER ||
        grid[idx + w] === MAT.FIRE ||
        grid[idx + w] === MAT.EMBER ||
        grid[idx - 1] === MAT.FIRE ||
        grid[idx + 1] === MAT.FIRE;

      if (nearFire) continue;

      if (regrow[idx] === 0) {
        // Stagger 240..540 ticks (~4–9s at 60Hz)
        regrow[idx] = 240 + this.randRange(300);
        continue;
      }

      // Faster healing next to intact logo neighbors -> organic sprouting
      const hasIntactNeighbor =
        grid[idx - 1] === desired ||
        grid[idx + 1] === desired ||
        grid[idx - w] === desired ||
        grid[idx + w] === desired;

      const dec = hasIntactNeighbor ? 2 : 1;
      if (regrow[idx] <= dec) {
        this.setCell(idx, desired as MaterialId, 0);
        this.regrowFlash[idx] = 14;
        regrow[idx] = 0;
        this.events.regrow++;
      } else {
        regrow[idx] -= dec;
      }
    }
  }

  /**
   * Ambient edge drizzle + periodic scripted chemistry showcases before the user interacts.
   */
  private stepAttractMode(): void {
    const w = this.width;
    const { x0, x1, y0, barY } = this.logo.bounds;

    // Gentle ambient sand / raindrop at outer margins every ~10 ticks
    if (this.tick % 10 === 0) {
      const leftSide = (this.rand() & 1) === 0;
      const rx = leftSide ? 12 + this.randRange(26) : w - 38 + this.randRange(26);
      const idx = 2 * w + rx;
      if (this.grid[idx] === MAT.EMPTY) {
        const dropMat = this.randRange(100) < 75 ? MAT.SAND : MAT.WATER;
        this.setCell(idx, dropMat, 0);
      }
    }

    if (this.attractCooldown > 0) {
      this.attractCooldown--;
      return;
    }

    const phase = this.attractPhase % 4;
    this.attractPhase++;
    this.attractCooldown = 270; // ~4.5s between scripted events

    if (phase === 0) {
      // Lightning strikes the left side of the metal underline and sparks up into the letters
      this.spawnLightningBolt(x0 + 6, barY, 3);
    } else if (phase === 1) {
      // Rain + seeds onto left dune to sprout grass
      const gx = 20 + this.randRange(16);
      this.paintCircle(gx, 16, 'water', 5);
      this.paintCircle(gx, 22, 'seed', 3);
    } else if (phase === 2) {
      // Flame licks the center letters (O / S) and sends smoke rising
      const fx = Math.floor((x0 + x1) * 0.5) + (this.randRange(24) - 12);
      this.paintCircle(fx, y0 + 12, 'fire', 4);
    } else {
      // Lightning strikes the right side of the metal underline
      this.spawnLightningBolt(x1 - 6, barY, 3);
    }
  }
}
