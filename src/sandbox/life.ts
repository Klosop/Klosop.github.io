import type {
  ExplosionImpulse,
  LightningStrikeEvent,
  SandboxAgent,
  SimCellQuery,
} from './agents';
import { MAT } from './materials';

export type CreatureKind = 'caveman' | 'rabbit' | 'bird' | 'fish';

interface Creature {
  kind: CreatureKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;          // -1 | 1
  hp: number;
  air: number;          // oxygen timer (land creatures underwater, fish out of water)
  fed: number;          // fed timer (rabbits breed; cavemen bounce)
  torch: number;        // caveman held torch countdown (> 0 = carrying torch!)
  alert: number;        // "!" startled speech pixel timer
  sit: number;          // caveman sitting by fire timer
  perch: number;        // bird perched timer
  hopCd: number;        // rabbit hop cooldown / wander timer
  breedCd: number;      // rabbit breed cooldown
  fallStart: number;    // y where current fall started
  ragdoll: number;      // explosion knockback tumble timer
  alive: boolean;
}

const CELL_SZ = 16;

export class LifeSystem implements SandboxAgent {
  public readonly id = 'life-system';
  public x = 0;
  public y = 0;
  public vx = 0;
  public vy = 0;
  public alive = true;

  public readonly creatures: Creature[] = [];
  public maxAgents: number;

  // Spatial hash buckets (rebuilt once per tick, zero allocation after warmup)
  private cols = 0;
  private rows = 0;
  private buckets: Creature[][] = [];

  private rng = 0x517cc1b7;

  constructor(maxAgents = 150) {
    this.maxAgents = maxAgents;
  }

  private rand(): number {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) / 4294967296;
  }

  public get count(): number {
    return this.creatures.length;
  }

  public clear(): void {
    this.creatures.length = 0;
  }

  public spawn(kind: CreatureKind, x: number, y: number, count = 1, spread = 4): number {
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      if (this.creatures.length >= this.maxAgents) break;
      const ox = count > 1 ? (this.rand() - 0.5) * spread * 2 : 0;
      const oy = count > 1 ? (this.rand() - 0.5) * spread : 0;
      this.creatures.push({
        kind,
        x: x + ox,
        y: y + oy,
        vx: kind === 'bird' ? (this.rand() < 0.5 ? -0.9 : 0.9) : 0,
        vy: 0,
        dir: this.rand() < 0.5 ? -1 : 1,
        hp: 3,
        air: 220,
        fed: 0,
        torch: 0,
        alert: 0,
        sit: 0,
        perch: 0,
        hopCd: Math.floor(this.rand() * 25),
        breedCd: 180,
        fallStart: y,
        ragdoll: 0,
        alive: true,
      });
      spawned++;
    }
    return spawned;
  }

  private rebuildSpatialGrid(w: number, h: number): void {
    const c = Math.ceil(w / CELL_SZ);
    const r = Math.ceil(h / CELL_SZ);
    const total = c * r;
    if (c !== this.cols || r !== this.rows) {
      this.cols = c;
      this.rows = r;
      this.buckets = Array.from({ length: total }, () => []);
    } else {
      for (let i = 0; i < total; i++) this.buckets[i].length = 0;
    }

    for (let i = 0; i < this.creatures.length; i++) {
      const cr = this.creatures[i];
      if (!cr.alive) continue;
      const bx = Math.max(0, Math.min(c - 1, (cr.x / CELL_SZ) | 0));
      const by = Math.max(0, Math.min(r - 1, (cr.y / CELL_SZ) | 0));
      this.buckets[by * c + bx].push(cr);
    }
  }

  private forEachNeighbor(
    x: number,
    y: number,
    radiusCells: number,
    fn: (other: Creature) => void
  ): void {
    const radB = Math.ceil(radiusCells / CELL_SZ);
    const bx = Math.max(0, Math.min(this.cols - 1, (x / CELL_SZ) | 0));
    const by = Math.max(0, Math.min(this.rows - 1, (y / CELL_SZ) | 0));
    const x0 = Math.max(0, bx - radB);
    const x1 = Math.min(this.cols - 1, bx + radB);
    const y0 = Math.max(0, by - radB);
    const y1 = Math.min(this.rows - 1, by + radB);

    for (let ry = y0; ry <= y1; ry++) {
      const off = ry * this.cols;
      for (let rx = x0; rx <= x1; rx++) {
        const list = this.buckets[off + rx];
        for (let k = 0; k < list.length; k++) {
          fn(list[k]);
        }
      }
    }
  }

  // ── Phase A Event Hooks (Explosions & Lightning) ───────────────────────────

  public onExplosion(impulse: ExplosionImpulse): void {
    const { x, y, radius, force } = impulse;
    const affectR = radius * 2.4;
    const affectR2 = affectR * affectR;

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;
      const dx = c.x - x;
      const dy = c.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > affectR2) continue;

      const dist = Math.max(1, Math.sqrt(d2));
      const power = 1 - dist / affectR;

      // Very close to blast core -> lethal
      if (dist < radius * 0.55 && c.kind !== 'bird') {
        c.hp = 0;
      }

      // Fling along ballistic ragdoll arc!
      c.vx += (dx / dist) * (1.8 + force * power * 3.4);
      c.vy += (dy / dist) * (1.4 + force * power * 2.6) - 2.2 * power;
      c.ragdoll = 45;
      c.alert = 65;
      c.sit = 0;
      c.perch = 0;
      c.dir = dx >= 0 ? 1 : -1;
    }
  }

  public onLightning(strike: LightningStrikeEvent): void {
    const { x1, y1 } = strike;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;
      const dist = Math.hypot(c.x - x1, c.y - y1);
      if (dist < 10) {
        c.hp = 0;
      } else if (dist < 48) {
        c.alert = 75;
        c.sit = 0;
        c.perch = 0;
        c.dir = c.x >= x1 ? 1 : -1;
        if (c.kind === 'bird') {
          c.vx = c.dir * 1.8;
          c.vy = -1.2;
        }
      }
    }
  }

  // ── Per-Tick Update ────────────────────────────────────────────────────────

  public update(sim: SimCellQuery, tick: number): void {
    if (this.creatures.length === 0) return;
    this.rebuildSpatialGrid(sim.width, sim.height);

    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      if (!c.alive) {
        this.creatures.splice(i, 1);
        continue;
      }

      if (c.alert > 0) c.alert--;
      if (c.fed > 0) c.fed--;
      if (c.ragdoll > 0) c.ragdoll--;
      if (c.breedCd > 0) c.breedCd--;

      if (c.hp <= 0) {
        this.killCreature(c, sim);
        this.creatures.splice(i, 1);
        continue;
      }

      if (c.kind === 'rabbit') this.updateRabbit(c, sim, tick);
      else if (c.kind === 'bird') this.updateBird(c, sim, tick);
      else if (c.kind === 'fish') this.updateFish(c, sim, tick);
      else this.updateCaveman(c, sim, tick);

      if (!c.alive || c.hp <= 0) {
        this.killCreature(c, sim);
        this.creatures.splice(i, 1);
      }
    }
  }

  private killCreature(c: Creature, sim: SimCellQuery): void {
    c.alive = false;
    const ix = Math.max(1, Math.min(sim.width - 2, c.x | 0));
    const iy = Math.max(1, Math.min(sim.height - 3, c.y | 0));
    // Tasteful death: small ash puff + tiny bone pixel (no gore)
    sim.setCellAt(ix, iy, MAT.ASH, 0, 0);
    if (c.kind === 'caveman' || c.kind === 'fish') {
      sim.setCellAt(ix, Math.max(1, iy - 1), MAT.BONE, 0, 0);
    }
    sim.setCellAt(Math.min(sim.width - 2, ix + 1), Math.max(1, iy - 1), MAT.SMOKE, 26, 0);
  }

  private checkHazards(c: Creature, sim: SimCellQuery): boolean {
    const ix = c.x | 0;
    const iy = c.y | 0;
    const mat = sim.getMaterial(ix, iy);
    const matAbove = sim.getMaterial(ix, iy - 1);

    // Direct fire/ember/spark
    if (sim.isFire(ix, iy) || sim.isFire(ix, iy - 1) || mat === MAT.SPARK) {
      c.hp = 0;
      return true;
    }

    // Electrified conductor or water!
    if (sim.isCharged(ix, iy) || sim.isCharged(ix, iy - 1)) {
      c.hp = 0;
      return true;
    }

    // Boiling/hot water
    if ((mat === MAT.WATER || matAbove === MAT.WATER) && sim.getTemperature(ix, iy) > 105) {
      c.hp = 0;
      return true;
    }

    return false;
  }

  // ── RABBIT ─────────────────────────────────────────────────────────────────

  private updateRabbit(c: Creature, sim: SimCellQuery, _tick: number): void {
    if (this.checkHazards(c, sim)) return;
    const w = sim.width;
    const h = sim.height;
    const ix = c.x | 0;
    const iy = c.y | 0;

    const inWater = sim.getMaterial(ix, iy) === MAT.WATER;
    if (inWater) {
      c.air--;
      c.vy -= 0.08; // tries to swim weakly
      if (c.air <= 0) { c.hp = 0; return; }
    } else {
      c.air = Math.min(220, c.air + 3);
    }

    const onGround = sim.isSolid(ix, iy + 1);
    if (!onGround) {
      c.vy = Math.min(3.4, c.vy + 0.14);
    } else {
      // Fall damage if flung very high
      if (c.y - c.fallStart > 48 && c.vy > 2.4) {
        c.hp = 0;
        return;
      }
      c.fallStart = c.y;
      c.vy = 0;
      c.vx *= 0.65;
    }

    // Check threats: nearby fire or caveman
    let fleeDir = 0;
    for (let dx = -10; dx <= 10; dx += 3) {
      if (sim.isFire(ix + dx, iy) || sim.isFire(ix + dx, iy - 2)) {
        fleeDir = dx >= 0 ? -1 : 1;
        c.alert = 30;
        break;
      }
    }
    if (fleeDir === 0) {
      this.forEachNeighbor(c.x, c.y, 24, (other) => {
        if (other === c || !other.alive) return;
        const d = Math.hypot(other.x - c.x, other.y - c.y);
        if (other.kind === 'caveman' && d < 22) {
          fleeDir = other.x > c.x ? -1 : 1;
          c.alert = 24;
        } else if (
          other.kind === 'rabbit' &&
          c.fed > 0 &&
          c.breedCd === 0 &&
          other.fed > 0 &&
          d < 9 &&
          this.creatures.length < this.maxAgents &&
          this.rand() < 0.02
        ) {
          c.breedCd = 420;
          other.breedCd = 420;
          this.spawn('rabbit', c.x, c.y - 2, 1, 2);
        }
      });
    }

    // Eat adjacent grass -> turns grass to dirt, feeds rabbit
    if (sim.getMaterial(ix, iy) === MAT.GRASS) {
      sim.setCellAt(ix, iy, MAT.DIRT, 0, 0);
      c.fed = 300;
    } else if (sim.getMaterial(ix + c.dir, iy) === MAT.GRASS) {
      sim.setCellAt(ix + c.dir, iy, MAT.DIRT, 0, 0);
      c.fed = 300;
    }

    // Hopping locomotion
    if (onGround && c.ragdoll === 0) {
      if (c.hopCd > 0) c.hopCd--;
      if (fleeDir !== 0) {
        c.dir = fleeDir;
        if (c.hopCd <= 2) {
          c.vx = c.dir * 1.35;
          c.vy = -1.75;
          c.hopCd = 14;
        }
      } else if (c.hopCd <= 0) {
        if (this.rand() < 0.28) c.dir = -c.dir;
        c.vx = c.dir * 0.85;
        c.vy = -1.45;
        c.hopCd = 20 + Math.floor(this.rand() * 24);
      }
    }

    this.moveBody(c, sim, w, h, 2);
  }

  // ── BIRD (Boids Flocking + Perching) ───────────────────────────────────────

  private updateBird(c: Creature, sim: SimCellQuery, _tick: number): void {
    if (this.checkHazards(c, sim)) return;
    const w = sim.width;
    const h = sim.height;
    const ix = c.x | 0;
    const iy = c.y | 0;

    // Perched on a high solid surface
    if (c.perch > 0) {
      c.perch--;
      c.vx = 0;
      c.vy = 0;
      if (!sim.isSolid(ix, iy + 1) || c.alert > 0) {
        c.perch = 0;
        c.vy = -1.1;
        c.vx = c.dir * 1.2;
      }
      return;
    }

    // Simple boids: separation, alignment, cohesion
    let sepX = 0, sepY = 0;
    let aliX = 0, aliY = 0;
    let cohX = 0, cohY = 0;
    let neighbors = 0;

    this.forEachNeighbor(c.x, c.y, 26, (other) => {
      if (other === c || !other.alive || other.kind !== 'bird' || other.perch > 0) return;
      const dx = other.x - c.x;
      const dy = other.y - c.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.1 || d > 26) return;
      neighbors++;
      aliX += other.vx;
      aliY += other.vy;
      cohX += other.x;
      cohY += other.y;
      if (d < 9) {
        sepX -= dx / d;
        sepY -= dy / d;
      }
    });

    if (neighbors > 0) {
      c.vx += sepX * 0.08 + ((aliX / neighbors) - c.vx) * 0.05 + ((cohX / neighbors) - c.x) * 0.004;
      c.vy += sepY * 0.08 + ((aliY / neighbors) - c.vy) * 0.05 + ((cohY / neighbors) - c.y) * 0.004;
    }

    // Soft flight corridor (upper 68% of canvas) + gentle flutter
    if (c.y < 12) c.vy += 0.12;
    if (c.y > h * 0.68) c.vy -= 0.1;
    if (c.x < 14) c.vx += 0.15;
    if (c.x > w - 14) c.vx -= 0.15;
    c.vx += (this.rand() - 0.5) * 0.08;
    c.vy += (this.rand() - 0.5) * 0.06;

    // Speed clamp
    const spd = Math.hypot(c.vx, c.vy);
    const maxSpd = c.alert > 0 ? 2.1 : 1.25;
    if (spd > maxSpd) {
      c.vx = (c.vx / spd) * maxSpd;
      c.vy = (c.vy / spd) * maxSpd;
    } else if (spd < 0.45) {
      c.vx += c.dir * 0.12;
    }

    if (Math.abs(c.vx) > 0.1) c.dir = c.vx >= 0 ? 1 : -1;

    const nx = c.x + c.vx;
    const ny = c.y + c.vy;
    const nix = nx | 0;
    const niy = ny | 0;

    // Perch on solid structures when gently descending
    if (c.vy > 0 && c.alert === 0 && sim.isSolid(nix, niy + 1) && !sim.isSolid(nix, niy)) {
      const under = sim.getMaterial(nix, niy + 1);
      if (under === MAT.WOOD || under === MAT.STONE || under === MAT.METAL || under === MAT.GLASS) {
        if (this.rand() < 0.35) {
          c.x = nix;
          c.y = niy;
          c.perch = 90 + Math.floor(this.rand() * 140);
          return;
        }
      }
      c.vy = -0.8;
    } else if (sim.isSolid(nix, niy) || sim.isLiquid(nix, niy)) {
      c.vx = -c.vx * 0.8;
      c.vy = -0.7;
    } else {
      c.x = Math.max(2, Math.min(w - 3, nx));
      c.y = Math.max(2, Math.min(h - 4, ny));
    }
  }

  // ── FISH ───────────────────────────────────────────────────────────────────

  private updateFish(c: Creature, sim: SimCellQuery, _tick: number): void {
    if (this.checkHazards(c, sim)) return;
    const w = sim.width;
    const h = sim.height;
    const ix = c.x | 0;
    const iy = c.y | 0;
    const inWater = sim.getMaterial(ix, iy) === MAT.WATER;

    if (inWater) {
      c.air = 220;
      if (this.rand() < 0.03) c.dir = -c.dir;
      c.vx = c.dir * 0.55;
      c.vy += (this.rand() - 0.5) * 0.12;
      c.vy = Math.max(-0.35, Math.min(0.35, c.vy));

      const nx = c.x + c.vx;
      const ny = c.y + c.vy;
      if (sim.getMaterial(nx | 0, ny | 0) === MAT.WATER) {
        c.x = nx;
        c.y = ny;
      } else {
        c.dir = -c.dir;
        c.vy = -c.vy;
      }
    } else {
      // Out of water: flop helplessly and suffocate after ~3.5s
      c.air--;
      if (c.air <= 0) { c.hp = 0; return; }
      const onGround = sim.isSolid(ix, iy + 1);
      if (onGround) {
        if (this.rand() < 0.12) {
          c.vy = -1.2;
          c.vx = (this.rand() - 0.5) * 1.4;
          c.dir = c.vx >= 0 ? 1 : -1;
        } else {
          c.vx *= 0.6;
          c.vy = 0;
        }
      } else {
        c.vy = Math.min(3.0, c.vy + 0.15);
      }
      this.moveBody(c, sim, w, h, 1);
    }
  }

  // ── CAVEMAN (Star Creature!) ───────────────────────────────────────────────

  private updateCaveman(c: Creature, sim: SimCellQuery, tick: number): void {
    if (this.checkHazards(c, sim)) return;
    const w = sim.width;
    const h = sim.height;
    const ix = c.x | 0;
    const iy = c.y | 0;

    // Swimming / drowning check
    const inWater = sim.getMaterial(ix, iy - 1) === MAT.WATER || sim.getMaterial(ix, iy - 2) === MAT.WATER;
    if (inWater) {
      c.air--;
      c.torch = 0; // water extinguishes torch!
      c.vy -= 0.06;
      if (c.air <= 0) { c.hp = 0; return; }
    } else {
      c.air = Math.min(240, c.air + 3);
    }

    const onGround = sim.isSolid(ix, iy + 1);
    if (!onGround) {
      c.vy = Math.min(3.5, c.vy + 0.15);
    } else {
      if (c.y - c.fallStart > 56 && c.vy > 2.6) {
        c.hp = 0;
        return;
      }
      c.fallStart = c.y;
      c.vy = 0;
      if (c.ragdoll === 0) c.vx *= 0.55;
    }

    // Active TORCH behavior: emit sparks & light nearby wood/grass/oil/fuse!
    if (c.torch > 0) {
      c.torch--;
      const tx = Math.max(1, Math.min(w - 2, ix + c.dir * 2));
      const ty = Math.max(1, iy - 3);
      if ((tick & 3) === 0 && sim.getMaterial(tx, ty - 1) === MAT.EMPTY) {
        sim.setCellAt(tx, ty - 1, MAT.FIRE, 10 + ((tick * 7) % 10), 210);
      }
      // Spread fire to nearby flammables (grass, wood, oil, fuse, gunpowder)
      if ((tick & 3) === 0) {
        for (let dy = -3; dy <= 2; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const fx = tx + dx;
            const fy = iy + dy;
            const fm = sim.getMaterial(fx, fy);
            if (fm === MAT.GRASS || fm === MAT.WOOD || fm === MAT.OIL || fm === MAT.FUSE || fm === MAT.GUNPOWDER) {
              if (this.rand() < 0.45) {
                sim.setCellAt(fx, fy, fm === MAT.GRASS || fm === MAT.WOOD ? MAT.EMBER : MAT.FIRE, 42, 220);
              }
            }
          }
        }
      }
    }

    if (onGround && c.ragdoll === 0) {
      // Scan nearby grid for fire/ember (for fleeing, torch pickup, or warmth)
      let nearFireX = 0;
      let nearFireDist = 999;
      let emberNearby = false;

      for (let dx = -22; dx <= 22; dx += 2) {
        for (let dy = -4; dy <= 4; dy += 2) {
          const m = sim.getMaterial(ix + dx, iy + dy);
          if (m === MAT.FIRE || m === MAT.EMBER) {
            const d = Math.abs(dx);
            if (d < nearFireDist) {
              nearFireDist = d;
              nearFireX = ix + dx;
            }
            if (d <= 12) emberNearby = true;
          }
        }
      }

      // 1. Pick up TORCH from burning wood / ember!
      if (emberNearby && c.torch === 0 && this.rand() < 0.14) {
        c.torch = 440 + Math.floor(this.rand() * 220);
        c.sit = 0;
        c.dir = nearFireX >= c.x ? -1 : 1; // march away carrying the torch!
        c.hopCd = 120;
      }

      // 2. Priority 1: Flee immediate fire (< 5 cells)
      if (nearFireDist < 5 && c.torch === 0) {
        c.sit = 0;
        c.alert = 30;
        c.dir = nearFireX >= c.x ? -1 : 1;
        c.vx = c.dir * 0.95;
      } else {
        // 3. Priority 2: Hunt nearby rabbit or fish at water's edge
        let prey: Creature | null = null;
        let preyDist = 38;
        this.forEachNeighbor(c.x, c.y, 38, (other) => {
          if (!other.alive || (other.kind !== 'rabbit' && other.kind !== 'fish')) return;
          const d = Math.hypot(other.x - c.x, other.y - c.y);
          if (d < preyDist) {
            preyDist = d;
            prey = other;
          }
        });

        if (prey !== null && c.fed === 0) {
          const target = prey as Creature;
          c.sit = 0;
          c.dir = target.x >= c.x ? 1 : -1;
          c.vx = c.dir * 0.62;
          if (preyDist < 4.5) {
            target.hp = 0;
            c.fed = 260;
            c.vy = -1.3; // happy bounce when fed!
          }
        } else if (nearFireDist >= 7 && nearFireDist <= 22 && c.torch === 0) {
          // 4. Priority 3: Warmth — gather near fire and sit!
          if (nearFireDist > 11) {
            c.dir = nearFireX >= c.x ? 1 : -1;
            c.vx = c.dir * 0.45;
            c.sit = 0;
          } else {
            c.dir = nearFireX >= c.x ? 1 : -1;
            c.vx = 0;
            c.sit = 40;
          }
        } else {
          // 5. Priority 4: Wander
          c.sit = Math.max(0, c.sit - 1);
          if (c.hopCd > 0) c.hopCd--;
          if (c.hopCd <= 0) {
            if (this.rand() < 0.35) c.dir = -c.dir;
            c.hopCd = 30 + Math.floor(this.rand() * 50);
          }
          c.vx = c.dir * (inWater ? 0.25 : 0.48);
        }
      }
    }

    this.moveBody(c, sim, w, h, 2);
  }

  private moveBody(c: Creature, sim: SimCellQuery, w: number, h: number, stepHeight: number): void {
    // Horizontal move with 1–2 cell step-up climbing
    const nx = c.x + c.vx;
    const nix = nx | 0;
    const iy = c.y | 0;

    if (nix >= 2 && nix < w - 2) {
      if (!sim.isSolid(nix, iy)) {
        c.x = nx;
      } else {
        // Try stepping up 1..stepHeight cells
        let climbed = false;
        for (let sh = 1; sh <= stepHeight; sh++) {
          if (!sim.isSolid(nix, iy - sh) && !sim.isSolid(nix, iy - sh - 1)) {
            c.x = nx;
            c.y -= sh;
            climbed = true;
            break;
          }
        }
        if (!climbed) {
          c.dir = -c.dir;
          c.vx = -c.vx * 0.4;
        }
      }
    } else {
      c.dir = -c.dir;
      c.vx = -c.vx * 0.4;
    }

    // Vertical move
    const ny = c.y + c.vy;
    const niy = ny | 0;
    const cx = c.x | 0;
    if (niy >= 2 && niy < h - 2) {
      if (!sim.isSolid(cx, niy)) {
        c.y = ny;
      } else {
        c.vy = 0;
      }
    } else {
      c.y = Math.max(2, Math.min(h - 3, ny));
      c.vy = 0;
    }
  }

  // ── Crisp Pixel Sprite Rendering (with 1-cell dark outline for separation) ──

  public render(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
    if (this.creatures.length === 0) return;
    const phase = (performance.now() / 150) | 0;
    const fullScale = width >= 360;
    const outline = '#120f0d';

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (!c.alive) continue;
      const x = Math.round(c.x);
      const y = Math.round(c.y);
      const d = c.dir;

      if (c.kind === 'caveman') {
        const sitOff = c.sit > 0 ? 1 : 0;
        const walking = Math.abs(c.vx) > 0.08 && c.sit === 0;
        const step = walking ? (phase & 1) : 0;

        if (fullScale) {
          // 5x9 caveman with 1-cell dark outline
          const by = y + sitOff;
          ctx.fillStyle = outline;
          ctx.fillRect(x - 3, by - 9, 7, 10); // silhouette outline
          ctx.fillRect(x - 2, by - 10, 5, 1);

          // Wild dark-brown hair
          ctx.fillStyle = '#4f2e19';
          ctx.fillRect(x - 2, by - 9, 5, 2);
          ctx.fillRect(x - d * 2, by - 7, 1, 2);
          // Warm skin head + face
          ctx.fillStyle = '#f2c29b';
          ctx.fillRect(x - 2, by - 7, 5, 2);
          // Crisp dark eye
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(x + d, by - 7, 1, 1);
          // Fur tunic + darker belt sash
          ctx.fillStyle = '#cc8142';
          ctx.fillRect(x - 2, by - 5, 5, 3);
          ctx.fillStyle = '#8c4c1e';
          ctx.fillRect(x - 2, by - 3, 5, 1);
          // Arm swinging forward
          ctx.fillStyle = '#eab892';
          ctx.fillRect(x + d * 2, by - 5 + step, 1, 2);
          // Legs (clear 2-frame stride or seated pose)
          ctx.fillStyle = '#dfb089';
          if (c.sit > 0) {
            ctx.fillRect(x - 1 + d, y - 1, 3, 2);
          } else if (step === 0) {
            ctx.fillRect(x - 2, y - 2, 2, 3);
            ctx.fillRect(x + 1, y - 2, 2, 2);
          } else {
            ctx.fillRect(x - 2, y - 2, 2, 2);
            ctx.fillRect(x + 1, y - 2, 2, 3);
          }

          // Held TORCH!
          if (c.torch > 0) {
            const tx = x + d * 3;
            ctx.fillStyle = outline;
            ctx.fillRect(tx - 1, by - 8, 3, 6);
            ctx.fillStyle = '#7c4e2a';
            ctx.fillRect(tx, by - 5, 1, 3);
            ctx.fillStyle = (phase & 1) ? '#ff5a1f' : '#ffd140';
            ctx.fillRect(tx - (phase & 1 ? 0 : 1), by - 8, 2, 3);
            ctx.fillStyle = '#fff5bd';
            ctx.fillRect(tx, by - 7, 1, 2);
          }

          // Startled "!" icon
          if (c.alert > 0) {
            ctx.fillStyle = outline;
            ctx.fillRect(x - 1, by - 14, 3, 5);
            ctx.fillStyle = '#ff5a1f';
            ctx.fillRect(x, by - 13, 1, 2);
            ctx.fillRect(x, by - 10, 1, 1);
          }
        } else {
          // Hero/compact 4x7 caveman with dark outline
          const by = y + sitOff;
          ctx.fillStyle = outline;
          ctx.fillRect(x - 2, by - 7, 5, 8);
          ctx.fillStyle = '#5c3a21';
          ctx.fillRect(x - 1, by - 6, 3, 1);
          ctx.fillStyle = '#f2c29b';
          ctx.fillRect(x - 1, by - 5, 3, 2);
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(d > 0 ? x + 1 : x - 1, by - 5, 1, 1);
          ctx.fillStyle = '#cc8142';
          ctx.fillRect(x - 1, by - 3, 3, 2);
          ctx.fillStyle = '#dfb089';
          if (c.sit > 0) {
            ctx.fillRect(x - 1 + d, y, 2, 1);
          } else {
            ctx.fillRect(x - 1 + step, y - 1, 1, 2);
            ctx.fillRect(x + 1 - step, y - 1, 1, 2);
          }
          if (c.torch > 0) {
            const tx = x + d * 2;
            ctx.fillStyle = '#7c4e2a';
            ctx.fillRect(tx, by - 4, 1, 2);
            ctx.fillStyle = (phase & 1) ? '#ff5a1f' : '#ffd140';
            ctx.fillRect(tx, by - 6, 1, 2);
          }
          if (c.alert > 0) {
            ctx.fillStyle = '#ff5a1f';
            ctx.fillRect(x, by - 10, 1, 2);
            ctx.fillRect(x, by - 7, 1, 1);
          }
        }
      } else if (c.kind === 'rabbit') {
        const hopping = Math.abs(c.vy) > 0.35;
        if (fullScale) {
          // 5x4 rabbit with upright ears, hop stretch & 1-cell dark outline
          ctx.fillStyle = outline;
          ctx.fillRect(x - 3, y - 4, 7, 5);
          ctx.fillRect(x - d * 2 - 1, y - 6, 4, 3);

          // Upright ears (2 ears)
          ctx.fillStyle = '#f7f2ea';
          ctx.fillRect(x - d, y - 5, 1, 2);
          ctx.fillRect(x - d * 2, y - 5 + (hopping ? 1 : 0), 1, 2);
          ctx.fillStyle = '#f29ca3';
          ctx.fillRect(x - d, y - 4, 1, 1);

          // Plump body + head
          ctx.fillStyle = '#f7f2ea';
          ctx.fillRect(x - 2, y - 3, 5, 3);
          // Cotton tail
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x - d * 3, y - 2, 1, 1);
          // Hop feet
          ctx.fillStyle = '#e5ddd2';
          if (hopping) {
            ctx.fillRect(x - 2, y, 2, 1);
            ctx.fillRect(x + 1, y - 1, 2, 1);
          } else {
            ctx.fillRect(x - 2, y, 2, 1);
            ctx.fillRect(x + 1, y, 2, 1);
          }
          // Eye & pink nose
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(x + d, y - 3, 1, 1);
          ctx.fillStyle = '#f29ca3';
          ctx.fillRect(x + d * 2, y - 2, 1, 1);
        } else {
          // Hero/compact 4x3 rabbit with dark outline
          ctx.fillStyle = outline;
          ctx.fillRect(x - 2, y - 3, 5, 4);
          ctx.fillRect(x - d - 1, y - 4, 3, 2);
          ctx.fillStyle = '#f7f2ea';
          ctx.fillRect(x - d, y - 4, 1, 2);
          ctx.fillRect(x - 1, y - 2, 3, 2);
          ctx.fillStyle = '#f29ca3';
          ctx.fillRect(x + d * 2, y - 2, 1, 1);
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(x + d, y - 2, 1, 1);
        }
      } else if (c.kind === 'bird') {
        const flap = c.perch > 0 ? 0 : (phase & 1);
        if (fullScale) {
          // 5x3 bird with sweeping wing flap & dark outline
          ctx.fillStyle = outline;
          ctx.fillRect(x - 3, y - 2, 7, 4);
          if (c.perch === 0) {
            ctx.fillRect(x - 4, y - 2 - flap, 2, 2);
            ctx.fillRect(x + 3, y - 2 - flap, 2, 2);
          }

          // Sky-blue body + lighter belly
          ctx.fillStyle = '#5ec2ff';
          ctx.fillRect(x - 2, y - 1, 5, 2);
          ctx.fillStyle = '#bae6ff';
          ctx.fillRect(x - 1, y, 3, 1);
          // Sweeping wings (up vs down)
          ctx.fillStyle = '#3ea8f5';
          if (c.perch === 0) {
            const wy = flap ? y - 2 : y;
            ctx.fillRect(x - 3, wy, 2, 1);
            ctx.fillRect(x + 2, wy, 2, 1);
          }
          // Eye & bright yellow beak
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(x + d, y - 1, 1, 1);
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(x + d * 3, y - 1, 1, 1);
        } else {
          ctx.fillStyle = outline;
          ctx.fillRect(x - 2, y - 2, 5, 4);
          ctx.fillStyle = '#5ec2ff';
          ctx.fillRect(x - 1, y - 1, 3, 2);
          ctx.fillRect(x - 2, y - 1 - flap, 1, 1);
          ctx.fillRect(x + 2, y - 1 - flap, 1, 1);
          ctx.fillStyle = '#ffd166';
          ctx.fillRect(x + d * 2, y, 1, 1);
        }
      } else if (c.kind === 'fish') {
        const wag = (phase & 1) ? 0 : 1;
        if (fullScale) {
          // 5x3 koi fish with forked wagging tail & dark outline
          ctx.fillStyle = outline;
          ctx.fillRect(x - 3, y - 2, 7, 4);

          // Koi-orange body
          ctx.fillStyle = '#ff8c42';
          ctx.fillRect(x - 2, y - 1, 4, 2);
          // White koi band
          ctx.fillStyle = '#faf6ef';
          ctx.fillRect(x, y - 1, 1, 2);
          // Dark eye
          ctx.fillStyle = '#120f0d';
          ctx.fillRect(x + d, y - 1, 1, 1);
          // Forked wagging tail
          ctx.fillStyle = '#ff5a1f';
          ctx.fillRect(x - d * 3, y - 1 + wag, 1, 1);
          ctx.fillRect(x - d * 3, y - wag, 1, 1);
        } else {
          ctx.fillStyle = outline;
          ctx.fillRect(x - 2, y - 2, 5, 4);
          ctx.fillStyle = '#ff8c42';
          ctx.fillRect(x - 1, y - 1, 3, 2);
          ctx.fillStyle = '#faf6ef';
          ctx.fillRect(x, y - 1, 1, 2);
          ctx.fillStyle = '#ff5a1f';
          ctx.fillRect(x - d * 2, y - 1 + wag, 1, 1);
        }
      }
    }
  }
}
