import { AgentRegistry, type SimCellQuery } from './agents';
import { LifeSystem, type CreatureKind } from './life';
import { buildLogoLayout, type LogoLayout } from './logo';
import { MAT, type MaterialId, type ToolId, TOOL_BY_ID } from './materials';

export interface StepEvents {
  fire: number;
  spark: number;
  steam: number;
  plant: number;
  regrow: number;
  boom: number;
  pop: number;
  sizzle: number;
  thunderDelayMs: number; // > 0 when a thunderstrike occurred this step
}

export interface LightningBranch {
  points: [number, number][];
  level: number; // 1 = primary branch, 2 = sub-branch, 3 = short tap
}

export interface LightningBolt {
  startX: number;
  targetX: number;
  targetY: number;
  trunk: [number, number][];
  branches: LightningBranch[];
  life: number;
  maxLife: number;
}

export interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

const MAX_DEBRIS = 720;

export class SandboxSim implements SimCellQuery {
  public readonly width: number;
  public readonly height: number;
  public readonly size: number;

  public readonly grid: Uint8Array;
  public readonly life: Uint8Array;
  public readonly temp: Uint8Array;
  public readonly variant: Uint8Array;
  public readonly charge: Uint8Array;
  public readonly regrowFlash: Uint8Array;
  public readonly scorch: Uint8Array;

  // Ballistic flying debris pool (zero-GC typed arrays)
  public readonly dX = new Float32Array(MAX_DEBRIS);
  public readonly dY = new Float32Array(MAX_DEBRIS);
  public readonly dVx = new Float32Array(MAX_DEBRIS);
  public readonly dVy = new Float32Array(MAX_DEBRIS);
  public readonly dMat = new Uint8Array(MAX_DEBRIS);
  public readonly dLife = new Uint8Array(MAX_DEBRIS);
  public debrisCount = 0;

  // Active branching lightning bolts, shockwave rings + visual flash/shake state
  public readonly bolts: LightningBolt[] = [];
  public readonly shockwaves: Shockwave[] = [];
  public skyFlash = 0;
  public blastFlash = 0;
  public shake = 0;

  // Phase B creature / non-grid agent registry
  public readonly agents = new AgentRegistry();
  public readonly lifeSystem: LifeSystem;

  private readonly updated: Uint8Array;
  private readonly regrow: Uint16Array;
  private readonly condQueue: Int32Array;
  public readonly logo: LogoLayout;
  public logoEnabled: boolean;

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
    boom: 0,
    pop: 0,
    sizzle: 0,
    thunderDelayMs: 0,
  };

  constructor(width = 280, height = 158, logoEnabled = true) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.logoEnabled = logoEnabled;

    this.grid = new Uint8Array(this.size);
    this.life = new Uint8Array(this.size);
    this.temp = new Uint8Array(this.size);
    this.variant = new Uint8Array(this.size);
    this.charge = new Uint8Array(this.size);
    this.regrowFlash = new Uint8Array(this.size);
    this.scorch = new Uint8Array(this.size);
    this.updated = new Uint8Array(this.size);
    this.regrow = new Uint16Array(this.size);
    this.condQueue = new Int32Array(4096);

    this.logo = buildLogoLayout(width, height);
    this.lifeSystem = new LifeSystem(logoEnabled ? 12 : 150);
    this.agents.register(this.lifeSystem);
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

  // ── SimCellQuery (Phase B agent API) ───────────────────────────────────────

  public getMaterial(x: number, y: number): MaterialId {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return MAT.BEDROCK;
    return this.grid[iy * this.width + ix] as MaterialId;
  }

  public getTemperature(x: number, y: number): number {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return 0;
    return this.temp[iy * this.width + ix];
  }

  public isSolid(x: number, y: number): boolean {
    const m = this.getMaterial(x, y);
    return (
      m === MAT.BEDROCK ||
      m === MAT.STONE ||
      m === MAT.WOOD ||
      m === MAT.METAL ||
      m === MAT.ICE ||
      m === MAT.GLASS ||
      m === MAT.FILTER ||
      m === MAT.TNT ||
      m === MAT.C4 ||
      m === MAT.FUSE ||
      m === MAT.SAND ||
      m === MAT.WET_SAND ||
      m === MAT.DIRT ||
      m === MAT.RUBBLE ||
      m === MAT.GROUNDS ||
      m === MAT.SPENT_GROUNDS ||
      m === MAT.GUNPOWDER
    );
  }

  public isLiquid(x: number, y: number): boolean {
    return this.isLiquidMat(this.getMaterial(x, y));
  }

  public isFire(x: number, y: number): boolean {
    const m = this.getMaterial(x, y);
    return m === MAT.FIRE || m === MAT.EMBER || m === MAT.LAVA;
  }

  public isCharged(x: number, y: number): boolean {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.charge[iy * this.width + ix] >= 6;
  }

  public setCellAt(x: number, y: number, mat: MaterialId, lifeVal = 0, tempVal = 0): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height - 2) return;
    this.setCell(iy * this.width + ix, mat, lifeVal, tempVal);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  public reset(): void {
    this.clearChamber();
    if (this.logoEnabled) {
      this.stampLogo();
      this.seedInitialDunes();
    }
  }

  public clearChamber(): void {
    this.grid.fill(MAT.EMPTY);
    this.life.fill(0);
    this.temp.fill(0);
    this.charge.fill(0);
    this.regrowFlash.fill(0);
    this.scorch.fill(0);
    this.regrow.fill(0);
    this.updated.fill(0);
    this.debrisCount = 0;
    this.bolts.length = 0;
    this.shockwaves.length = 0;
    this.lifeSystem.clear();
    this.skyFlash = 0;
    this.blastFlash = 0;
    this.shake = 0;
    this.tick = 0;
    this.attractPhase = 0;
    this.attractCooldown = 95;

    for (let i = 0; i < this.size; i++) {
      this.variant[i] = this.rand() & 7;
    }

    // Indestructible bedrock floor (bottom 2 rows)
    const w = this.width;
    const h = this.height;
    for (let y = h - 2; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        this.grid[rowOff + x] = MAT.BEDROCK;
      }
    }
  }

  public stampLogo(): void {
    const { home, homeIndices } = this.logo;
    for (let k = 0; k < homeIndices.length; k++) {
      const idx = homeIndices[k];
      this.setCell(idx, home[idx] as MaterialId, 0, 0);
    }
  }

  public toggleLogo(): boolean {
    this.logoEnabled = !this.logoEnabled;
    const { home, homeIndices } = this.logo;
    if (this.logoEnabled) {
      this.stampLogo();
    } else {
      for (let k = 0; k < homeIndices.length; k++) {
        const idx = homeIndices[k];
        if (this.grid[idx] === home[idx]) {
          this.setCell(idx, MAT.EMPTY, 0, 0);
        }
        this.regrow[idx] = 0;
      }
    }
    return this.logoEnabled;
  }

  private seedInitialDunes(): void {
    const w = this.width;
    const floorY = this.height - 3;
    for (let x = 10; x < 44; x++) {
      const d = Math.abs(x - 27);
      const peak = Math.max(0, 7 - Math.floor(d * 0.42));
      for (let h = 0; h < peak; h++) {
        this.grid[(floorY - h) * w + x] = MAT.SAND;
      }
    }
    for (let x = w - 44; x < w - 10; x++) {
      const d = Math.abs(x - (w - 27));
      const peak = Math.max(0, 6 - Math.floor(d * 0.4));
      for (let h = 0; h < peak; h++) {
        this.grid[(floorY - h) * w + x] = MAT.SAND;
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

  private isLiquidMat(mat: number): boolean {
    return (
      mat === MAT.WATER ||
      mat === MAT.COFFEE ||
      mat === MAT.MILK ||
      mat === MAT.LATTE ||
      mat === MAT.OIL ||
      mat === MAT.NITRO ||
      mat === MAT.MUD
    );
  }

  private isGasMat(mat: number): boolean {
    return mat === MAT.SMOKE || mat === MAT.STEAM || mat === MAT.FIRE;
  }

  // ── Painting & Tools ───────────────────────────────────────────────────────

  private isCreatureTool(toolId: ToolId): toolId is CreatureKind {
    return toolId === 'caveman' || toolId === 'rabbit' || toolId === 'bird' || toolId === 'fish';
  }

  private spawnCreatureBrush(kind: CreatureKind, x: number, y: number, radius: number): void {
    const count = radius <= 4 ? 1 : radius <= 8 ? 2 : radius <= 12 ? 3 : 5;
    const spread = Math.max(3, Math.min(14, radius));
    const cx = Math.max(2, Math.min(this.width - 3, x));
    const cy = Math.max(2, Math.min(this.height - 4, y));
    this.lifeSystem.spawn(kind, cx, cy, count, spread);
  }

  public paintLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    toolId: ToolId,
    radius: number
  ): void {
    if (toolId === 'lightning') {
      this.spawnThunderstrike(x1, y1);
      return;
    }
    if (this.isCreatureTool(toolId)) {
      this.spawnCreatureBrush(toolId, x1, y1, radius);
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
    while (steps < 320) {
      this.paintCircle(cx, cy, toolId, radius);
      if (cx === tx && cy === ty) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
      steps++;
    }
  }

  public paintCircle(cx: number, cy: number, toolId: ToolId, radius: number): void {
    if (this.isCreatureTool(toolId)) {
      this.spawnCreatureBrush(toolId, cx, cy, radius);
      return;
    }
    const tool = TOOL_BY_ID[toolId];
    if (!tool) return;

    const mat = tool.material;
    const isHotWater = toolId === 'hot_water';
    const isSparkTool = toolId === 'spark';
    const w = this.width;
    const h = this.height;
    const r = Math.max(1, radius | 0);

    // TNT paints as recognizable rectangular bundled sticks/crate + top fuse nub!
    if (mat === MAT.TNT) {
      const halfW = Math.max(1, r === 1 ? 1 : r - 1);
      const halfH = Math.max(2, r === 1 ? 2 : r);
      for (let dy = -halfH; dy <= halfH; dy++) {
        const y = cy + dy;
        if (y < 1 || y >= h - 2) continue;
        const rowOff = y * w;
        for (let dx = -halfW; dx <= halfW; dx++) {
          const x = cx + dx;
          if (x < 0 || x >= w) continue;
          const idx = rowOff + x;
          if (this.grid[idx] !== MAT.BEDROCK) {
            this.setCell(idx, MAT.TNT, 0, 0);
            this.scorch[idx] = 0;
          }
        }
      }
      // Short fuse nub protruding from the top center of the TNT block
      for (let fy = 1; fy <= 2; fy++) {
        const y = cy - halfH - fy;
        if (y >= 1 && y < h - 2 && cx >= 0 && cx < w) {
          const fIdx = y * w + cx;
          if (this.grid[fIdx] === MAT.EMPTY) {
            this.setCell(fIdx, MAT.FUSE, 0, 0);
          }
        }
      }
      return;
    }

    const span = r === 1 ? 0 : r - 1;
    const r2 = span === 0 ? 0 : (span + 0.35) * (span + 0.35);

    const isSpray =
      mat === MAT.SAND ||
      mat === MAT.DIRT ||
      mat === MAT.WATER ||
      mat === MAT.OIL ||
      mat === MAT.NITRO ||
      mat === MAT.FIRE ||
      mat === MAT.SEED ||
      mat === MAT.GROUNDS ||
      mat === MAT.GUNPOWDER ||
      mat === MAT.MILK ||
      isSparkTool;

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
          if (cur !== MAT.BEDROCK) {
            this.setCell(idx, MAT.EMPTY, 0, 0);
          }
          continue;
        }

        if (isSparkTool) {
          if (cur === MAT.METAL || cur === MAT.WATER || cur === MAT.COFFEE) {
            this.conductElectricity(x, y);
          } else if (cur === MAT.C4) {
            this.detonate(x, y, 22, true);
          } else if (cur === MAT.NITRO) {
            this.detonate(x, y, 13, false);
          } else if (cur === MAT.TNT && this.life[idx] === 0) {
            this.life[idx] = 20 + this.randRange(14);
            this.events.sizzle++;
          } else if (cur === MAT.GUNPOWDER) {
            this.igniteGunpowder(x, y, idx);
          } else if (cur === MAT.FUSE && this.life[idx] === 0) {
            this.life[idx] = 6;
            this.events.sizzle++;
          } else if (cur === MAT.OIL) {
            this.setCell(idx, MAT.FIRE, 28 + this.randRange(20), 230);
          } else if (cur === MAT.EMPTY && (r === 1 || this.randRange(100) < 35)) {
            this.setCell(idx, MAT.SPARK, 8 + this.randRange(10), 140);
            this.events.spark++;
          }
          continue;
        }

        if (isSpray) {
          const density =
            r === 1 ? 100
            : mat === MAT.SEED ? 22
            : mat === MAT.FIRE ? 55
            : mat === MAT.NITRO ? 45
            : mat === MAT.GROUNDS || mat === MAT.GUNPOWDER ? 62
            : 68;
          if (density < 100 && this.randRange(100) >= density) continue;

          if (mat === MAT.FIRE) {
            if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
              this.setCell(idx, MAT.FIRE, 24 + this.randRange(26), 220);
            } else if (cur === MAT.WOOD || cur === MAT.GRASS) {
              this.setCell(idx, MAT.EMBER, 55 + this.randRange(50), 210);
            } else if (cur === MAT.ICE) {
              this.setCell(idx, MAT.WATER, 0, 30);
            } else if (cur === MAT.GUNPOWDER) {
              this.igniteGunpowder(x, y, idx);
            } else if (cur === MAT.FUSE && this.life[idx] === 0) {
              this.life[idx] = 6;
            } else if (cur === MAT.TNT && this.life[idx] === 0) {
              this.life[idx] = 24 + this.randRange(14);
            } else if (cur === MAT.OIL) {
              this.setCell(idx, MAT.FIRE, 32 + this.randRange(24), 230);
            } else if (cur === MAT.NITRO) {
              this.detonate(x, y, 10);
            }
          } else if (cur === MAT.EMPTY || cur === MAT.SMOKE || cur === MAT.STEAM) {
            const initLife = mat === MAT.GROUNDS ? 180 : mat === MAT.SEED ? 1 : 0;
            const initTemp = isHotWater ? 175 : 0;
            this.setCell(idx, mat, initLife, initTemp);
          }
        } else {
          // Static solids: stone, wood, metal, ice, filter, fuse, tnt, c4
          if (cur !== MAT.BEDROCK) {
            this.setCell(idx, mat, 0, 0);
          }
        }
      }
    }
  }

  // ── Real Branching Thunderstrike ───────────────────────────────────────────

  private subdividePath(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    disp: number,
    depth: number
  ): [number, number][] {
    if (depth <= 0) {
      return [[x0, y0], [x1, y1]];
    }
    const mx = (x0 + x1) * 0.5 + ((this.randRange(200) - 100) / 100) * disp;
    const my = (y0 + y1) * 0.5;
    const clampedMx = Math.max(2, Math.min(this.width - 3, mx));
    const left = this.subdividePath(x0, y0, clampedMx, my, disp * 0.55, depth - 1);
    const right = this.subdividePath(clampedMx, my, x1, y1, disp * 0.55, depth - 1);
    left.pop();
    return left.concat(right);
  }

  private jitterPolyline(pts: [number, number][], amount: number): void {
    for (let i = 1; i < pts.length - 1; i++) {
      const dx = ((this.randRange(201) - 100) / 100) * amount;
      pts[i][0] = Math.max(2, Math.min(this.width - 3, pts[i][0] + dx));
    }
  }

  public spawnThunderstrike(targetX: number, targetY: number): void {
    const w = this.width;
    const h = this.height;
    const tx = Math.max(2, Math.min(w - 3, targetX | 0));
    const ty = Math.max(4, Math.min(h - 3, targetY | 0));

    const startX = Math.max(4, Math.min(w - 5, tx + (this.randRange(44) - 22)));
    const trunk = this.subdividePath(startX, 0, tx, ty, Math.max(12, ty * 0.24), 4);

    // 2–3 level recursive branching ending in short taps
    const branches: LightningBranch[] = [];
    const primaryCount = 3 + this.randRange(2);
    for (let b = 0; b < primaryCount; b++) {
      const idx = 2 + this.randRange(Math.max(1, trunk.length - 5));
      const [bx, by] = trunk[idx];
      const side = (b & 1) ? 1 : -1;
      const ex = Math.max(2, Math.min(w - 3, bx + side * (16 + this.randRange(28))));
      const ey = Math.min(h - 3, by + 16 + this.randRange(34));
      const p1 = this.subdividePath(bx, by, ex, ey, 8, 2);
      branches.push({ points: p1, level: 1 });

      // Level-2 sub-branches off primary branch
      const subCount = 1 + this.randRange(2);
      for (let s = 0; s < subCount; s++) {
        const sIdx = 1 + this.randRange(Math.max(1, p1.length - 2));
        const [sx, sy] = p1[sIdx];
        const sSide = this.randRange(100) < 65 ? side : -side;
        const sex = Math.max(2, Math.min(w - 3, sx + sSide * (8 + this.randRange(16))));
        const sey = Math.min(h - 3, sy + 8 + this.randRange(18));
        const p2 = this.subdividePath(sx, sy, sex, sey, 4.5, 2);
        branches.push({ points: p2, level: 2 });

        // Level-3 short tap
        if (this.randRange(100) < 60 && p2.length >= 3) {
          const [tx3, ty3] = p2[Math.floor(p2.length * 0.5)];
          const tSide = (this.rand() & 1) ? 1 : -1;
          const tex = Math.max(2, Math.min(w - 3, tx3 + tSide * (4 + this.randRange(8))));
          const tey = Math.min(h - 3, ty3 + 4 + this.randRange(8));
          branches.push({ points: [[tx3, ty3], [tex, tey]], level: 3 });
        }
      }
    }

    this.bolts.push({
      startX,
      targetX: tx,
      targetY: ty,
      trunk,
      branches,
      life: 11,
      maxLife: 11,
    });
    this.skyFlash = 1.0;
    this.shake = Math.min(1, this.shake + 0.45);

    // Delayed thunder scaled by vertical distance from top
    this.events.thunderDelayMs = Math.round(45 + (ty / h) * 190);
    this.events.spark += 4;

    // Scatter white-hot sparks outward from strike point
    for (let s = 0; s < 12; s++) {
      const ang = (s / 12) * Math.PI * 2 + (this.randRange(100) / 100) * 0.5;
      const spd = 1.6 + (this.randRange(100) / 100) * 3.0;
      this.spawnDebris(tx, Math.max(2, ty - 1), Math.cos(ang) * spd, Math.sin(ang) * spd - 1.4, MAT.SPARK);
    }

    // Impact chemistry around (tx, ty)
    const impactR = 5;
    for (let dy = -impactR; dy <= impactR; dy++) {
      const iy = ty + dy;
      if (iy < 1 || iy >= h - 2) continue;
      for (let dx = -impactR; dx <= impactR; dx++) {
        if (dx * dx + dy * dy > impactR * impactR) continue;
        const ix = tx + dx;
        if (ix < 1 || ix >= w - 1) continue;
        const idx = iy * w + ix;
        const m = this.grid[idx];

        if (m === MAT.SAND || m === MAT.WET_SAND) {
          // Fulgurite! Lightning fuses sand into translucent glass!
          if (dx * dx + dy * dy <= 16 || this.randRange(100) < 65) {
            this.setCell(idx, MAT.GLASS, 0, 180);
          }
        } else if (m === MAT.METAL || m === MAT.WATER || m === MAT.COFFEE) {
          this.conductElectricity(ix, iy);
        } else if (m === MAT.C4) {
          this.detonate(ix, iy, 22, true);
        } else if (m === MAT.TNT) {
          this.detonate(ix, iy, 14, false);
        } else if (m === MAT.NITRO) {
          this.detonate(ix, iy, 13, false);
        } else if (m === MAT.GUNPOWDER) {
          this.igniteGunpowder(ix, iy, idx);
        } else if (m === MAT.FUSE) {
          this.life[idx] = 6;
        } else if (m === MAT.WOOD || m === MAT.GRASS) {
          this.setCell(idx, MAT.EMBER, 55 + this.randRange(45), 220);
          this.events.fire++;
        } else if (m === MAT.OIL) {
          this.setCell(idx, MAT.FIRE, 34 + this.randRange(24), 240);
          this.events.fire++;
        } else if (m === MAT.ICE) {
          this.setCell(idx, MAT.WATER, 0, 90);
        } else if (m === MAT.EMPTY && this.randRange(100) < 35) {
          this.setCell(idx, MAT.SPARK, 6 + this.randRange(6), 140);
        }
      }
    }

    // Notify Phase B agents
    this.agents.notifyLightning({ x0: startX, y0: 0, x1: tx, y1: ty, points: trunk });
  }

  // ── Electrical Conduction (Metal & Water Circuits) ─────────────────────────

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

    const maxNodes = grid[startIdx] === MAT.METAL ? 2400 : 1800;
    let visited = 0;

    while (head < tail && visited < maxNodes) {
      const idx = queue[head++];
      visited++;
      const mat = grid[idx];
      const cx = idx % w;
      const cy = (idx - cx) / w;

      if ((mat === MAT.WATER || mat === MAT.COFFEE) && cy > 0 && grid[idx - w] === MAT.EMPTY && this.randRange(100) < 42) {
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
          if (tail < queue.length) queue[tail++] = nIdx;
        } else if (nMat === MAT.C4) {
          // Electric circuit detonates C4!
          this.detonate(nx, ny, 22, true);
        } else if (nMat === MAT.NITRO) {
          this.detonate(nx, ny, 13, false);
        } else if (nMat === MAT.TNT && this.life[nIdx] === 0) {
          this.life[nIdx] = 16 + this.randRange(14);
          this.events.sizzle++;
        } else if (nMat === MAT.GUNPOWDER) {
          this.igniteGunpowder(nx, ny, nIdx);
        } else if (nMat === MAT.FUSE && this.life[nIdx] === 0) {
          this.life[nIdx] = 6;
          this.events.sizzle++;
        } else if (mat === MAT.METAL && (nMat === MAT.WOOD || nMat === MAT.GRASS)) {
          if (this.randRange(100) < 26) {
            this.setCell(nIdx, MAT.EMBER, 50 + this.randRange(55), 200);
            this.events.fire++;
          }
        } else if (mat === MAT.METAL && nMat === MAT.OIL) {
          this.setCell(nIdx, MAT.FIRE, 32 + this.randRange(24), 230);
          this.events.fire++;
        } else if (mat === MAT.METAL && nMat === MAT.EMPTY && this.randRange(100) < 10) {
          this.setCell(nIdx, MAT.SPARK, 4 + this.randRange(4), 120);
        }
      }
    }

    if (visited > 0) this.events.spark += Math.min(4, Math.ceil(visited / 20));
  }

  // ── Explosions & Ballistic Flying Debris ───────────────────────────────────

  private spawnDebris(x: number, y: number, vx: number, vy: number, mat: MaterialId): void {
    if (this.debrisCount >= MAX_DEBRIS) return;
    const i = this.debrisCount++;
    this.dX[i] = x;
    this.dY[i] = y;
    this.dVx[i] = vx;
    this.dVy[i] = vy;
    this.dMat[i] = mat;
    this.dLife[i] = 35 + this.randRange(35);
  }

  private igniteGunpowder(x: number, y: number, idx: number): void {
    this.setCell(idx, MAT.FIRE, 18 + this.randRange(18), 240);
    this.events.pop++;
    const w = this.width;
    const h = this.height;
    // Small pop: ignite immediate gunpowder & kick nearby loose cells slightly
    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h - 2) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const nIdx = ny * w + nx;
        const m = this.grid[nIdx];
        if (m === MAT.GUNPOWDER && this.life[nIdx] === 0) {
          this.life[nIdx] = 2 + this.randRange(3); // chain burn in 2–4 ticks
        } else if (m === MAT.TNT && this.life[nIdx] === 0) {
          this.life[nIdx] = 18 + this.randRange(14);
        } else if (m === MAT.FUSE && this.life[nIdx] === 0) {
          this.life[nIdx] = 6;
        }
      }
    }
  }

  public detonate(cx: number, cy: number, baseRadius: number, isC4 = false): void {
    const w = this.width;
    const h = this.height;
    const grid = this.grid;

    // Count nearby explosive cluster to scale blast radius
    let cluster = 0;
    for (let dy = -6; dy <= 6; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= h - 2) continue;
      for (let dx = -6; dx <= 6; dx++) {
        const nx = cx + dx;
        if (nx < 0 || nx >= w) continue;
        const m = grid[ny * w + nx];
        if (m === MAT.TNT || m === MAT.C4 || m === MAT.NITRO) cluster++;
      }
    }
    const maxR = isC4 ? 38 : 28;
    const R = Math.min(maxR, Math.round(baseRadius + Math.min(isC4 ? 12 : 9, cluster * 0.18)));
    const r2 = R * R;
    const innerR2 = Math.round(r2 * 0.48);
    const scorchR = R + 4;
    const scorchR2 = scorchR * scorchR;
    const velScale = (isC4 ? 1.45 : 1.18) * (0.85 + R / 28);

    const minY = Math.max(1, cy - scorchR);
    const maxY = Math.min(h - 3, cy + scorchR);
    const minX = Math.max(1, cx - scorchR);
    const maxX = Math.min(w - 2, cx + scorchR);

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const rowOff = y * w;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > scorchR2) continue;

        const idx = rowOff + x;
        const m = grid[idx];

        // Outer scorch ring on surviving surfaces (darkens stone/dirt/wood/sand/bedrock)
        if (d2 > r2) {
          if (
            m === MAT.STONE ||
            m === MAT.DIRT ||
            m === MAT.WOOD ||
            m === MAT.SAND ||
            m === MAT.WET_SAND ||
            m === MAT.RUBBLE ||
            m === MAT.METAL ||
            m === MAT.BEDROCK
          ) {
            this.scorch[idx] = Math.min(255, this.scorch[idx] + 185);
          }
          continue;
        }

        if (m === MAT.BEDROCK) {
          this.scorch[idx] = Math.min(255, this.scorch[idx] + 210);
          continue;
        }

        const dist = Math.max(1, Math.sqrt(d2));
        const power = 1 - dist / (R + 1);
        const speed = (2.2 + power * 4.6) * velScale;
        const vx = (dx / dist) * speed + ((this.randRange(140) - 70) / 100);
        const vy = (dy / dist) * speed - 1.8 * velScale;

        // Chain reactions on explosives!
        if (m === MAT.TNT) {
          if (d2 <= innerR2) {
            this.setCell(idx, MAT.FIRE, 28 + this.randRange(24), 250);
          } else if (this.life[idx] === 0) {
            this.life[idx] = 3 + this.randRange(7); // staggered chain ripple!
          }
          continue;
        }
        if (m === MAT.C4) {
          if (d2 <= innerR2) {
            this.setCell(idx, MAT.FIRE, 32 + this.randRange(24), 255);
          } else if (this.life[idx] === 0) {
            this.life[idx] = 3 + this.randRange(5);
          }
          continue;
        }
        if (m === MAT.NITRO) {
          this.setCell(idx, MAT.FIRE, 26 + this.randRange(20), 245);
          continue;
        }
        if (m === MAT.GUNPOWDER) {
          this.igniteGunpowder(x, y, idx);
          continue;
        }

        if (m === MAT.METAL) {
          this.temp[idx] = Math.min(240, this.temp[idx] + 110);
          this.scorch[idx] = Math.min(255, this.scorch[idx] + 160);
          continue;
        }

        if (d2 <= innerR2) {
          // Big fireball core: C4 shatters stone cleanly; TNT chips inner stone
          if (m === MAT.STONE) {
            if (isC4 || this.randRange(100) < 42) {
              if (this.randRange(100) < (isC4 ? 65 : 48)) {
                this.spawnDebris(x, y, vx, vy, MAT.RUBBLE);
              }
              this.setCell(idx, this.randRange(100) < 80 ? MAT.FIRE : MAT.SMOKE, 26 + this.randRange(28), 245);
            } else {
              this.scorch[idx] = Math.min(255, this.scorch[idx] + 220);
            }
            continue;
          }
          if (m === MAT.WOOD) {
            if (this.randRange(100) < 58) {
              this.spawnDebris(x, y, vx, vy, this.randRange(100) < 55 ? MAT.EMBER : MAT.WOOD);
            }
          } else if (
            m === MAT.SAND ||
            m === MAT.WET_SAND ||
            m === MAT.DIRT ||
            m === MAT.WATER ||
            m === MAT.OIL ||
            m === MAT.RUBBLE
          ) {
            if (this.randRange(100) < 62) {
              this.spawnDebris(x, y, vx, vy, m as MaterialId);
            }
          }
          if (this.randRange(100) < 80) {
            this.setCell(idx, MAT.FIRE, 24 + this.randRange(28), 245);
          } else {
            this.setCell(idx, MAT.SMOKE, 48 + this.randRange(50), 0);
          }
          continue;
        }

        // Outer blast wave: break solids & fling loose cells!
        if (m === MAT.STONE) {
          const breakChance = isC4 ? 92 : 22;
          if (this.randRange(100) < breakChance) {
            if (this.randRange(100) < (isC4 ? 62 : 40)) {
              this.setCell(idx, MAT.EMPTY, 0, 0);
              this.spawnDebris(x, y, vx, vy, MAT.RUBBLE);
            } else {
              this.setCell(idx, MAT.RUBBLE, 0, 0);
              this.scorch[idx] = 180;
            }
          } else {
            this.scorch[idx] = Math.min(255, this.scorch[idx] + 200);
          }
        } else if (m === MAT.WOOD || m === MAT.GRASS) {
          if (this.randRange(100) < 42) {
            this.setCell(idx, MAT.EMPTY, 0, 0);
            this.spawnDebris(x, y, vx, vy, this.randRange(100) < 60 ? MAT.EMBER : MAT.WOOD);
          } else if (this.randRange(100) < 55) {
            this.setCell(idx, MAT.EMBER, 55 + this.randRange(55), 215);
          } else {
            this.setCell(idx, MAT.FIRE, 22 + this.randRange(22), 230);
          }
        } else if (m === MAT.GLASS) {
          this.setCell(idx, MAT.EMPTY, 0, 0);
          if (this.randRange(100) < 65) this.spawnDebris(x, y, vx, vy, MAT.SAND);
        } else if (m === MAT.ICE) {
          this.setCell(idx, this.randRange(100) < 55 ? MAT.WATER : MAT.STEAM, 38, 70);
        } else if (m === MAT.EMPTY) {
          const roll = this.randRange(100);
          if (roll < 20) {
            this.setCell(idx, MAT.FIRE, 18 + this.randRange(24), 210);
          } else if (roll < 36) {
            this.setCell(idx, MAT.SMOKE, 46 + this.randRange(54), 0);
          }
        } else {
          // Loose powders & liquids fly outward!
          this.setCell(idx, MAT.EMPTY, 0, 0);
          if (this.randRange(100) < 76) {
            this.spawnDebris(x, y, vx, vy, m as MaterialId);
          }
        }
      }
    }

    // Arcing embers that rain back down after the fireball
    const emberCount = isC4 ? 20 : 12;
    for (let e = 0; e < emberCount; e++) {
      const ang = -Math.PI * (0.12 + (this.randRange(100) / 100) * 0.76);
      const spd = (2.4 + (this.randRange(100) / 100) * 3.8) * velScale;
      this.spawnDebris(cx, Math.max(2, cy - 2), Math.cos(ang) * spd, Math.sin(ang) * spd, MAT.EMBER);
    }

    // Expanding shockwave ring (grows and fades over ~150ms = 9 ticks)
    if (this.shockwaves.length < 16) {
      this.shockwaves.push({
        x: cx,
        y: cy,
        radius: Math.max(3, Math.round(R * 0.35)),
        maxRadius: Math.round(R * (isC4 ? 1.6 : 1.45)),
        life: 9,
        maxLife: 9,
      });
    }

    this.blastFlash = Math.min(1, this.blastFlash + (isC4 ? 0.95 : 0.75));
    this.shake = Math.min(1, this.shake + Math.min(1, R / (isC4 ? 14 : 18)));
    this.events.boom += isC4 || R >= 18 ? 2 : 1;

    // Notify Phase B agents
    this.agents.notifyExplosion({ x: cx, y: cy, radius: R, force: (R / 9) * (isC4 ? 1.35 : 1.0) });
  }

  private stepDebris(): void {
    const w = this.width;
    const h = this.height;
    const grid = this.grid;

    for (let i = this.debrisCount - 1; i >= 0; i--) {
      this.dVy[i] += 0.14;
      this.dVx[i] *= 0.99;
      const nx = this.dX[i] + this.dVx[i];
      const ny = this.dY[i] + this.dVy[i];
      const ix = nx | 0;
      const iy = ny | 0;

      this.dLife[i]--;

      const outOfBounds = ix < 1 || ix >= w - 1 || iy < 1 || iy >= h - 2;
      if (outOfBounds || this.dLife[i] <= 0) {
        if (!outOfBounds) {
          const idx = iy * w + ix;
          const dm = this.dMat[i] as MaterialId;
          if (grid[idx] === MAT.EMPTY || this.isGasMat(grid[idx])) {
            const initL = dm === MAT.EMBER ? 42 : dm === MAT.SPARK ? 6 : 0;
            const initT = dm === MAT.EMBER ? 210 : dm === MAT.SPARK ? 140 : 0;
            this.setCell(idx, dm, initL, initT);
          }
        }
        this.removeDebris(i);
        continue;
      }

      const nextIdx = iy * w + ix;
      const cur = grid[nextIdx];
      if (cur !== MAT.EMPTY && !this.isGasMat(cur)) {
        // Land at previous empty cell
        const px = Math.max(1, Math.min(w - 2, this.dX[i] | 0));
        const py = Math.max(1, Math.min(h - 3, this.dY[i] | 0));
        const pIdx = py * w + px;
        const dm = this.dMat[i] as MaterialId;
        if (grid[pIdx] === MAT.EMPTY || this.isGasMat(grid[pIdx])) {
          const initL = dm === MAT.EMBER ? 42 : dm === MAT.SPARK ? 6 : 0;
          const initT = dm === MAT.EMBER ? 210 : dm === MAT.SPARK ? 140 : 0;
          this.setCell(pIdx, dm, initL, initT);
        }
        this.removeDebris(i);
        continue;
      }

      this.dX[i] = nx;
      this.dY[i] = ny;
    }
  }

  private removeDebris(i: number): void {
    const last = --this.debrisCount;
    if (i !== last) {
      this.dX[i] = this.dX[last];
      this.dY[i] = this.dY[last];
      this.dVx[i] = this.dVx[last];
      this.dVy[i] = this.dVy[last];
      this.dMat[i] = this.dMat[last];
      this.dLife[i] = this.dLife[last];
    }
  }

  // ── Main Simulation Tick ───────────────────────────────────────────────────

  public step(attractMode: boolean): StepEvents {
    this.tick++;
    const stamp = (this.tick & 254) + 1;
    this.events.fire = 0;
    this.events.spark = 0;
    this.events.steam = 0;
    this.events.plant = 0;
    this.events.regrow = 0;
    this.events.boom = 0;
    this.events.pop = 0;
    this.events.sizzle = 0;
    this.events.thunderDelayMs = 0;

    // Decay visual flashes, camera shake, active lightning bolts (with return-stroke re-jitter), and shockwaves
    if (this.skyFlash > 0) this.skyFlash = Math.max(0, this.skyFlash - 0.16);
    if (this.blastFlash > 0) this.blastFlash = Math.max(0, this.blastFlash - 0.14);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - 0.08);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      bolt.life--;
      if (bolt.life <= 0) {
        this.bolts.splice(i, 1);
      } else if (bolt.life === 8 || bolt.life === 5) {
        // Return-stroke strobe: re-jitter geometry & pulse sky flash
        this.jitterPolyline(bolt.trunk, 2.2);
        for (const br of bolt.branches) this.jitterPolyline(br.points, 1.4);
        this.skyFlash = Math.max(this.skyFlash, bolt.life === 8 ? 0.9 : 0.65);
      }
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life--;
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1);
      } else {
        const progress = 1 - sw.life / sw.maxLife;
        sw.radius = Math.max(3, Math.round(sw.maxRadius * (0.28 + 0.72 * progress)));
      }
    }

    if (attractMode && this.logoEnabled) {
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
        if (
          mat === MAT.EMPTY ||
          mat === MAT.BEDROCK ||
          mat === MAT.STONE ||
          mat === MAT.GLASS ||
          mat === MAT.FILTER
        ) {
          continue;
        }

        switch (mat) {
          case MAT.SAND:
            this.updateSand(x, y, idx, stamp, false);
            break;
          case MAT.WET_SAND:
            this.updateSand(x, y, idx, stamp, true);
            break;
          case MAT.DIRT:
            this.updateDirt(x, y, idx, stamp);
            break;
          case MAT.RUBBLE:
          case MAT.BONE:
            this.updateRubble(x, y, idx, stamp);
            break;
          case MAT.GROUNDS:
          case MAT.SPENT_GROUNDS:
            this.updateGrounds(x, y, idx, stamp);
            break;
          case MAT.GUNPOWDER:
            this.updateGunpowder(x, y, idx, stamp);
            break;
          case MAT.FUSE:
            this.updateFuse(x, y, idx);
            break;
          case MAT.TNT:
            this.updateTnt(x, y, idx);
            break;
          case MAT.C4:
            this.updateC4(x, y, idx);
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
          case MAT.OIL:
          case MAT.NITRO:
          case MAT.MUD:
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

    this.stepDebris();
    if (this.logoEnabled) {
      this.stepLogoRegrowth();
    }
    this.agents.updateAll(this, this.tick);
    return this.events;
  }

  // ── Material Updates ───────────────────────────────────────────────────────

  private updateDirt(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;

    // Water turns dirt into heavy MUD
    if (
      (y > 0 && grid[idx - w] === MAT.WATER) ||
      (x > 0 && grid[idx - 1] === MAT.WATER) ||
      (x < w - 1 && grid[idx + 1] === MAT.WATER) ||
      grid[idx + w] === MAT.WATER
    ) {
      this.setCell(idx, MAT.MUD, 0, 0);
      return;
    }

    const below = idx + w;
    const belowMat = grid[below];
    if (belowMat === MAT.FILTER) return;

    if (belowMat === MAT.EMPTY || this.isLiquidMat(belowMat) || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }

    // Steep angle of repose (higher friction than sand: 72% resists diagonal slide)
    if (this.randRange(100) < 72) return;

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && (grid[below + dir] === MAT.EMPTY || this.isLiquidMat(grid[below + dir]))) {
      this.swap(idx, below + dir, stamp);
    } else if (x - dir >= 0 && x - dir < w && (grid[below - dir] === MAT.EMPTY || this.isLiquidMat(grid[below - dir]))) {
      this.swap(idx, below - dir, stamp);
    }
  }

  private updateRubble(x: number, _y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];
    if (belowMat === MAT.FILTER) return;

    if (belowMat === MAT.EMPTY || this.isLiquidMat(belowMat) || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }

    if (this.randRange(100) < 45) return;
    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
    } else if (x - dir >= 0 && x - dir < w && grid[below - dir] === MAT.EMPTY) {
      this.swap(idx, below - dir, stamp);
    }
  }

  private updateGunpowder(x: number, y: number, idx: number, stamp: number): void {
    const l = this.life[idx];
    if (l > 0) {
      if (l <= 1) {
        this.igniteGunpowder(x, y, idx);
        return;
      }
      this.life[idx] = l - 1;
      return;
    }

    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];
    if (belowMat === MAT.FILTER) return;

    if (belowMat === MAT.EMPTY || this.isLiquidMat(belowMat) || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }
    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
    } else if (x - dir >= 0 && x - dir < w && grid[below - dir] === MAT.EMPTY) {
      this.swap(idx, below - dir, stamp);
    }
  }

  private updateFuse(x: number, y: number, idx: number): void {
    const l = this.life[idx];
    if (l === 0) return;

    const w = this.width;
    const h = this.height;
    const grid = this.grid;

    // Emit sparkling golden front while burning
    if (y > 0 && grid[idx - w] === MAT.EMPTY && this.randRange(100) < 60) {
      this.setCell(idx - w, MAT.FIRE, 8 + this.randRange(8), 210);
      this.events.sizzle++;
    }

    if (l > 1) {
      this.life[idx] = l - 1;
      return;
    }

    // Burned out: ignite adjacent fuse, gunpowder, TNT, oil, nitro, wood (NOT C4!)
    this.setCell(idx, MAT.SMOKE, 16 + this.randRange(16), 0);
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h - 2) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const nIdx = ny * w + nx;
        const m = grid[nIdx];
        if (m === MAT.FUSE && this.life[nIdx] === 0) {
          this.life[nIdx] = 6;
        } else if (m === MAT.GUNPOWDER) {
          this.igniteGunpowder(nx, ny, nIdx);
        } else if (m === MAT.TNT && this.life[nIdx] === 0) {
          this.life[nIdx] = 22 + this.randRange(12);
        } else if (m === MAT.NITRO) {
          this.detonate(nx, ny, 10);
        } else if (m === MAT.OIL) {
          this.setCell(nIdx, MAT.FIRE, 30 + this.randRange(20), 230);
        } else if (m === MAT.WOOD || m === MAT.GRASS) {
          this.setCell(nIdx, MAT.EMBER, 50 + this.randRange(40), 200);
        }
      }
    }
  }

  private updateTnt(x: number, y: number, idx: number): void {
    const l = this.life[idx];
    if (l === 0) return;
    this.events.sizzle++;
    if (y > 0 && this.grid[idx - this.width] === MAT.EMPTY && this.randRange(100) < 40) {
      this.setCell(idx - this.width, MAT.FIRE, 10 + this.randRange(10), 210);
    }
    if (l <= 1) {
      this.detonate(x, y, 14, false);
    } else {
      this.life[idx] = l - 1;
    }
  }

  private updateC4(x: number, y: number, idx: number): void {
    // life > 0 on C4 is ONLY set by explosion shock (delayed chain detonation)
    const l = this.life[idx];
    if (l === 0) return;
    if (l <= 1) {
      this.detonate(x, y, 22, true);
    } else {
      this.life[idx] = l - 1;
    }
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
      } else if (this.isLiquidMat(m) && t > 50) {
        temp[n] = Math.min(235, temp[n] + Math.max(4, (t - 40) >> 3));
      }
    }
    if (t > 0) t = Math.max(0, t - 2);
    temp[idx] = t;
  }

  private updateGrounds(x: number, _y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.FILTER) return;
    if (belowMat === MAT.EMPTY || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }
    if (this.isLiquidMat(belowMat)) {
      if (this.randRange(100) < 42) this.swap(idx, below, stamp);
      return;
    }

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w) {
      const m1 = grid[below + dir];
      if (m1 === MAT.EMPTY || (this.isLiquidMat(m1) && this.randRange(100) < 35)) {
        this.swap(idx, below + dir, stamp);
        return;
      }
    }
    if (x - dir >= 0 && x - dir < w) {
      const m2 = grid[below - dir];
      if (m2 === MAT.EMPTY || (this.isLiquidMat(m2) && this.randRange(100) < 35)) {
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

    if (belowMat === MAT.EMPTY || this.isLiquidMat(belowMat) || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }

    if (wet && this.randRange(100) < 65) return;

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w) {
      const m1 = grid[below + dir];
      if (m1 === MAT.EMPTY || this.isLiquidMat(m1) || this.isGasMat(m1)) {
        this.swap(idx, below + dir, stamp);
        return;
      }
    }
    if (x - dir >= 0 && x - dir < w) {
      const m2 = grid[below - dir];
      if (m2 === MAT.EMPTY || this.isLiquidMat(m2) || this.isGasMat(m2)) {
        this.swap(idx, below - dir, stamp);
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

    if (belowMat === MAT.EMPTY || this.isLiquidMat(belowMat) || this.isGasMat(belowMat)) {
      this.swap(idx, below, stamp);
      return;
    }

    const richSoil = belowMat === MAT.DIRT || belowMat === MAT.MUD;
    const goodSoil =
      richSoil ||
      belowMat === MAT.SAND ||
      belowMat === MAT.WET_SAND ||
      belowMat === MAT.GRASS ||
      belowMat === MAT.WOOD ||
      belowMat === MAT.GROUNDS ||
      belowMat === MAT.SPENT_GROUNDS;

    if (goodSoil) {
      const hasWater =
        belowMat === MAT.WET_SAND ||
        belowMat === MAT.MUD ||
        (y > 0 && grid[idx - w] === MAT.WATER) ||
        (x > 0 && (grid[idx - 1] === MAT.WATER || grid[idx - 1] === MAT.WET_SAND || grid[idx - 1] === MAT.MUD)) ||
        (x < w - 1 && (grid[idx + 1] === MAT.WATER || grid[idx + 1] === MAT.WET_SAND || grid[idx + 1] === MAT.MUD));

      if (hasWater) {
        // Grass grows far taller & lusher on DIRT/MUD than on SAND
        const growthEnergy = richSoil ? 10 + this.randRange(9) : 4 + this.randRange(6);
        this.setCell(idx, MAT.GRASS, growthEnergy, 0);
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

  private updateLiquid(x: number, y: number, idx: number, stamp: number, mat: MaterialId): void {
    const w = this.width;
    const h = this.height;
    const grid = this.grid;
    const life = this.life;
    const temp = this.temp;

    // 1. Temperature dynamics for water/coffee/latte/milk
    let t = temp[idx];
    if (t > 0 && mat !== MAT.OIL && mat !== MAT.NITRO && mat !== MAT.MUD) {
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

    // 2. Oil floats on top of water!
    if (mat === MAT.OIL && y > 0) {
      const above = idx - w;
      const am = grid[above];
      if (am === MAT.WATER || am === MAT.COFFEE || am === MAT.MILK || am === MAT.LATTE) {
        this.swap(idx, above, stamp);
        return;
      }
    }

    // 3. Chemistry with 4-neighbors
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

      if (mat === MAT.NITRO && (nMat === MAT.FIRE || nMat === MAT.EMBER || nMat === MAT.SPARK || temp[idx] > 90)) {
        this.detonate(x, y, 10);
        return;
      }

      if (mat === MAT.OIL && (nMat === MAT.FIRE || nMat === MAT.EMBER)) {
        this.setCell(idx, MAT.FIRE, 32 + this.randRange(26), 235);
        if (y > 0 && grid[idx - w] === MAT.EMPTY) {
          this.setCell(idx - w, MAT.SMOKE, 45 + this.randRange(40), 0);
        }
        this.events.fire++;
        return;
      }

      if (mat === MAT.MUD && (nMat === MAT.FIRE || nMat === MAT.EMBER) && this.randRange(100) < 15) {
        this.setCell(idx, MAT.DIRT, 0, 0);
        if (y > 0 && grid[idx - w] === MAT.EMPTY) {
          this.setCell(idx - w, MAT.STEAM, 28 + this.randRange(24), 110);
          this.events.steam++;
        }
        return;
      }

      if ((mat === MAT.WATER || mat === MAT.COFFEE || mat === MAT.MILK || mat === MAT.LATTE) && (nMat === MAT.FIRE || nMat === MAT.EMBER)) {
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

      if (mat === MAT.COFFEE && nMat === MAT.WATER && this.randRange(100) < 30 && life[idx] > 14) {
        const half = life[idx] >> 1;
        life[idx] = half;
        grid[nIdx] = MAT.COFFEE;
        life[nIdx] = half;
        const avgT = (temp[idx] + temp[nIdx]) >> 1;
        temp[idx] = avgT;
        temp[nIdx] = avgT;
        continue;
      }

      if (mat === MAT.COFFEE && nMat === MAT.COFFEE) {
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
        const tStep = (temp[idx] - temp[nIdx]) >> 2;
        temp[idx] -= tStep;
        temp[nIdx] += tStep;
        continue;
      }

      if ((mat === MAT.MILK && nMat === MAT.COFFEE) || (mat === MAT.COFFEE && nMat === MAT.MILK)) {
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

    // 4. Movement: fall down, nitro impact check, percolation, filter drip, flow sideways
    const below = idx + w;
    const belowMat = grid[below];

    if (belowMat === MAT.EMPTY || belowMat === MAT.SMOKE || belowMat === MAT.STEAM) {
      if (mat === MAT.NITRO) {
        life[idx] = Math.min(255, life[idx] + 1); // track fall speed
      }
      this.swap(idx, below, stamp);
      return;
    }

    // Nitro impact detonation!
    if (mat === MAT.NITRO) {
      if (life[idx] >= 6) {
        this.detonate(x, y, 10);
        return;
      }
      life[idx] = 0;
    }

    // Water sinks under oil
    if (mat === MAT.WATER && belowMat === MAT.OIL) {
      this.swap(idx, below, stamp);
      return;
    }

    // Percolate downward through coffee grounds
    if ((belowMat === MAT.GROUNDS || belowMat === MAT.SPENT_GROUNDS) && (mat === MAT.WATER || mat === MAT.COFFEE)) {
      const percChance = temp[idx] > 65 ? 11 : 4;
      if (this.randRange(100) < percChance) {
        this.swap(idx, below, stamp);
        return;
      }
    }

    // Slow drip through FILTER (up to 3 cells thick)
    if (belowMat === MAT.FILTER && mat !== MAT.MUD) {
      const dripChance =
        mat === MAT.MILK || mat === MAT.LATTE || mat === MAT.OIL ? 5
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

    if (belowMat === MAT.FIRE && mat !== MAT.OIL && mat !== MAT.NITRO) {
      this.setCell(below, MAT.STEAM, 40 + this.randRange(35), 140);
      this.setCell(idx, MAT.EMPTY, 0, 0);
      this.events.steam++;
      return;
    }

    // Mud flows very slowly
    if (mat === MAT.MUD && this.randRange(100) < 70) return;

    const dir = (this.rand() & 1) ? 1 : -1;
    if (x + dir >= 0 && x + dir < w && grid[below + dir] === MAT.EMPTY) {
      this.swap(idx, below + dir, stamp);
      return;
    }
    if (x - dir >= 0 && x - dir < w && grid[below - dir] === MAT.EMPTY) {
      this.swap(idx, below - dir, stamp);
      return;
    }

    const maxFlow = mat === MAT.MUD ? 2 : mat === MAT.MILK ? 3 : 4;
    for (let step = 1; step <= maxFlow; step++) {
      const nx = x + dir * step;
      if (nx < 0 || nx >= w) break;
      const nIdx = idx + dir * step;
      const m = grid[nIdx];
      if (m === MAT.EMPTY) {
        this.swap(idx, nIdx, stamp);
        return;
      }
      if (!this.isLiquidMat(m)) break;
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
      if (!this.isLiquidMat(m)) break;
    }
  }

  private updateFire(x: number, y: number, idx: number, stamp: number): void {
    const w = this.width;
    const grid = this.grid;
    const life = this.life;

    if (life[idx] <= 1 || y <= 0) {
      if (this.randRange(100) < 32) {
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

      if (nMat === MAT.OIL) {
        this.setCell(nIdx, MAT.FIRE, 34 + this.randRange(26), 235);
        this.events.fire++;
      } else if (nMat === MAT.NITRO) {
        const nx = nIdx % w;
        const ny = (nIdx - nx) / w;
        this.detonate(nx, ny, 10);
        return;
      } else if (nMat === MAT.GUNPOWDER) {
        const nx = nIdx % w;
        const ny = (nIdx - nx) / w;
        this.igniteGunpowder(nx, ny, nIdx);
      } else if (nMat === MAT.FUSE && this.life[nIdx] === 0) {
        this.life[nIdx] = 6;
        this.events.sizzle++;
      } else if (nMat === MAT.TNT && this.life[nIdx] === 0) {
        this.life[nIdx] = 22 + this.randRange(14);
        this.events.sizzle++;
      } else if (nMat === MAT.C4) {
        // Realistic C4: burns slowly on fire, NEVER explodes from fire!
        if (this.randRange(100) < 3) {
          this.setCell(nIdx, MAT.FIRE, 24 + this.randRange(20), 210);
          this.events.fire++;
        }
      } else if (nMat === MAT.WATER || nMat === MAT.COFFEE || nMat === MAT.MILK || nMat === MAT.LATTE) {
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
      this.setCell(idx, this.randRange(100) < 55 ? MAT.ASH : MAT.EMPTY, 0, 0);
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
      if (nMat === MAT.WATER || nMat === MAT.COFFEE || nMat === MAT.MILK || nMat === MAT.LATTE) {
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
      } else if (nMat === MAT.TNT && this.life[nIdx] === 0) {
        this.life[nIdx] = 24 + this.randRange(12);
      } else if (nMat === MAT.GUNPOWDER) {
        const nx = nIdx % w;
        const ny = (nIdx - nx) / w;
        this.igniteGunpowder(nx, ny, nIdx);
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
      if (this.grid[up] === MAT.EMPTY) this.swap(idx, up, stamp);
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
    const dy = this.randRange(3) - 1;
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
    } else if (nMat === MAT.C4) {
      this.detonate(nx, ny, 16);
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.NITRO) {
      this.detonate(nx, ny, 10);
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.TNT && this.life[nIdx] === 0) {
      this.life[nIdx] = 16 + this.randRange(14);
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.GUNPOWDER) {
      this.igniteGunpowder(nx, ny, nIdx);
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.FUSE && this.life[nIdx] === 0) {
      this.life[nIdx] = 6;
      this.setCell(idx, MAT.EMPTY, 0, 0);
    } else if (nMat === MAT.OIL) {
      this.setCell(nIdx, MAT.FIRE, 30 + this.randRange(20), 230);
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
      if (m === MAT.FIRE || m === MAT.EMBER || m === MAT.LAVA || (this.isLiquidMat(m) && this.temp[n] > 90)) {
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

    // Gentle living world around the KLOSOP logo (never runs under prefers-reduced-motion)
    if (this.lifeSystem.count === 0 && this.tick >= 20) {
      const floorY = this.height - 6;
      this.lifeSystem.spawn('caveman', Math.max(18, x0 + 12), Math.max(8, barY - 8), 1, 2);
      this.lifeSystem.spawn('caveman', Math.min(w - 18, x1 - 14), Math.max(8, barY - 8), 1, 2);
      this.lifeSystem.spawn('rabbit', 26, floorY - 5, 1, 2);
      this.lifeSystem.spawn('rabbit', w - 28, floorY - 5, 1, 2);
    }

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
      // Branching thunderstrike hits the left end of the metal underline
      this.spawnThunderstrike(x0 + 6, barY);
    } else if (phase === 1) {
      // Rain + seeds onto left dune
      const gx = 20 + this.randRange(16);
      this.paintCircle(gx, 16, 'water', 5);
      this.paintCircle(gx, 22, 'seed', 3);
    } else if (phase === 2) {
      // Flame licks center letters
      const fx = Math.floor((x0 + x1) * 0.5) + (this.randRange(24) - 12);
      this.paintCircle(fx, y0 + 12, 'fire', 4);
    } else {
      // Thunderstrike hits right end of the metal bar
      this.spawnThunderstrike(x1 - 6, barY);
    }
  }
}
