/**
 * Phase B Hook Contract — Non-Grid Agents (Creatures / Actors)
 *
 * This module defines the interface between the cellular-automata grid (`SandboxSim`)
 * and future non-grid living agents (Phase B creatures, walkers, climbers, etc.).
 *
 * How Phase B plugs in:
 * 1. Implement `SandboxAgent` with `update(sim, tick)`, optional `onExplosion(impulse)`,
 *    optional `onLightning(strike)`, and optional `render(ctx, width, height)`.
 * 2. Register instances on `sim.agents.register(agent)` (or via `handle.agents`).
 * 3. Each fixed simulation tick, `SandboxSim.step()` calls `agents.updateAll(sim, tick)`.
 *    Agents query terrain/hazards via `SimCellQuery` (`isSolid`, `isLiquid`, `isFire`,
 *    `getTemperature`, `getMaterial`, `setCell`).
 * 4. Whenever an explosion detonates or a lightning bolt strikes, `SandboxSim` automatically
 *    broadcasts `ExplosionImpulse` / `LightningStrikeEvent` to all registered agents so they
 *    can take knockback, ignite, drown, or die.
 * 5. After `SandboxRenderer.render()` writes the grid `ImageData` and lightning overlays,
 *    it calls `agents.renderAll(ctx, width, height)` to draw crisp agent sprites on top.
 *
 * In Phase A, `AgentRegistry` is empty and all calls are O(1) no-ops.
 */

import type { MaterialId } from './materials';

export interface SimCellQuery {
  readonly width: number;
  readonly height: number;
  getMaterial(x: number, y: number): MaterialId;
  getTemperature(x: number, y: number): number;
  isCharged(x: number, y: number): boolean;
  isSolid(x: number, y: number): boolean;
  isLiquid(x: number, y: number): boolean;
  isFire(x: number, y: number): boolean;
  setCellAt(x: number, y: number, mat: MaterialId, life?: number, temp?: number): void;
}

export interface ExplosionImpulse {
  x: number;
  y: number;
  radius: number;
  force: number;
}

export interface LightningStrikeEvent {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  points: ReadonlyArray<[number, number]>;
}

export interface SandboxAgent {
  readonly id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alive: boolean;
  update(sim: SimCellQuery, tick: number): void;
  onExplosion?(impulse: ExplosionImpulse): void;
  onLightning?(strike: LightningStrikeEvent): void;
  render?(ctx: CanvasRenderingContext2D, width: number, height: number): void;
}

export class AgentRegistry {
  private readonly list: SandboxAgent[] = [];

  public get count(): number {
    return this.list.length;
  }

  public register(agent: SandboxAgent): void {
    this.list.push(agent);
  }

  public unregister(id: string): void {
    const idx = this.list.findIndex((a) => a.id === id);
    if (idx !== -1) this.list.splice(idx, 1);
  }

  public clear(): void {
    this.list.length = 0;
  }

  public updateAll(sim: SimCellQuery, tick: number): void {
    if (this.list.length === 0) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      if (!a.alive) {
        this.list.splice(i, 1);
        continue;
      }
      a.update(sim, tick);
    }
  }

  public notifyExplosion(impulse: ExplosionImpulse): void {
    if (this.list.length === 0) return;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.alive && a.onExplosion) a.onExplosion(impulse);
    }
  }

  public notifyLightning(strike: LightningStrikeEvent): void {
    if (this.list.length === 0) return;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.alive && a.onLightning) a.onLightning(strike);
    }
  }

  public renderAll(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (this.list.length === 0) return;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.alive && a.render) a.render(ctx, width, height);
    }
  }
}
