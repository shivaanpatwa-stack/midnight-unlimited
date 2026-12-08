/**
 * Streams pooled chunks around the player. Chunks behind are released back
 * to the pool and rebuilt ahead; nothing is created after startup.
 */
import * as THREE from 'three';
import { Chunk } from './Chunk';
import { CHUNK_LENGTH, Road } from './Road';
import type { WorldMaterials } from './Materials';

export class ChunkManager {
  readonly group = new THREE.Group();
  private pool: Chunk[] = [];
  private active = new Map<number, Chunk>();
  private chunksAhead: number;
  private chunksBehind = 2;
  private density: number;
  /** Max chunks built per frame (spreads cost; the lookahead hides pop-in). */
  private buildBudget = 1;
  private lastCentre = -1;
  private road: Road;
  private origin: THREE.Vector3;

  constructor(road: Road, mats: WorldMaterials, origin: THREE.Vector3, chunksAhead: number, density: number, shadows: boolean) {
    this.road = road;
    this.origin = origin;
    this.chunksAhead = chunksAhead;
    this.density = density;
    const total = chunksAhead + this.chunksBehind + 2;
    for (let i = 0; i < total; i++) {
      const c = new Chunk(mats, shadows);
      this.pool.push(c);
      this.group.add(c.group);
    }
  }

  get activeCount(): number {
    return this.active.size;
  }
  get poolSize(): number {
    return this.pool.length;
  }

  /** Build all needed chunks immediately (used on session start). */
  warm(playerS: number): void {
    this.buildBudget = 999;
    this.update(playerS);
    this.buildBudget = 1;
  }

  update(playerS: number): void {
    const oldest = Math.floor(this.road.minS / CHUNK_LENGTH);
    const pc = Math.max(oldest, Math.floor(playerS / CHUNK_LENGTH));
    const lo = Math.max(oldest, pc - this.chunksBehind);
    const hi = pc + this.chunksAhead;
    if (pc === this.lastCentre && this.active.size === hi - lo + 1) return;
    this.lastCentre = pc;
    this.road.ensure((hi + 2) * CHUNK_LENGTH);
    for (const [idx, ch] of this.active) {
      if (idx < lo || idx > hi) {
        ch.release();
        this.active.delete(idx);
      }
    }
    let built = 0;
    // Build nearest-first so the space right in front of the player is never empty.
    for (let idx = pc; idx <= hi && built < this.buildBudget; idx++) {
      if (this.active.has(idx)) continue;
      const ch = this.pool.find((c) => c.index === -1);
      if (!ch) break;
      ch.build(idx, this.road, this.origin, this.density);
      this.active.set(idx, ch);
      built++;
    }
    for (let idx = pc - 1; idx >= lo && built < this.buildBudget; idx--) {
      if (this.active.has(idx)) continue;
      const ch = this.pool.find((c) => c.index === -1);
      if (!ch) break;
      ch.build(idx, this.road, this.origin, this.density);
      this.active.set(idx, ch);
      built++;
    }
    for (const [idx, ch] of this.active) ch.setDetail(idx <= pc + 3 && idx >= pc - 1);
  }

  /** Switch to a new road (new session / seed). Releases all chunks back to the pool. */
  setRoad(road: Road): void {
    this.releaseAll();
    this.road = road;
  }

  /** Dispose GPU geometry (used when graphics quality changes rebuild the world systems). */
  dispose(): void {
    this.releaseAll();
    for (const chunk of this.pool) chunk.dispose();
    this.group.removeFromParent();
  }

  applyOrigin(): void {
    for (const ch of this.active.values()) ch.applyOrigin(this.origin);
  }

  chunkAt(idx: number): Chunk | undefined {
    return this.active.get(idx);
  }

  releaseAll(): void {
    this.lastCentre = -1;
    for (const ch of this.active.values()) ch.release();
    this.active.clear();
  }
}
