/**
 * Rapier collision world. Used for vehicle-vs-vehicle collision detection
 * (broad phase + exact OBB contact with normals and penetration depth).
 * Vehicle *motion* is handled by the arcade models; Rapier only answers
 * "what is touching what, and along which normal".
 *
 * Colliders live in floating-origin (render) space so f32 precision holds.
 */
import RAPIER from '@dimforge/rapier3d-compat';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  if (!ready) ready = RAPIER.init();
  return ready;
}

export interface ContactResult {
  /** User id of the other collider. */
  id: number;
  /** Normal pointing from the other body toward the player (world XZ). */
  nx: number;
  nz: number;
  /** Penetration depth (>= 0). */
  depth: number;
  px: number;
  py: number;
  pz: number;
}

export class PhysicsWorld {
  private world: RAPIER.World;
  private player: RAPIER.Collider | null = null;
  private others = new Map<number, RAPIER.Collider>();
  private handleToId = new Map<number, number>();
  private quat = { x: 0, y: 0, z: 0, w: 1 };

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = 1 / 120;
  }

  setPlayerBox(hx: number, hy: number, hz: number): void {
    if (this.player) this.world.removeCollider(this.player, false);
    this.player = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setSensor(true));
  }

  addBox(id: number, hx: number, hy: number, hz: number): void {
    this.removeBox(id);
    const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setSensor(true));
    this.others.set(id, c);
    this.handleToId.set(c.handle, id);
  }

  removeBox(id: number): void {
    const c = this.others.get(id);
    if (c) {
      this.handleToId.delete(c.handle);
      this.world.removeCollider(c, false);
      this.others.delete(id);
    }
  }

  setEnabled(id: number, enabled: boolean): void {
    this.others.get(id)?.setEnabled(enabled);
  }

  private yawQuat(yaw: number) {
    this.quat.y = Math.sin(yaw / 2);
    this.quat.w = Math.cos(yaw / 2);
    return this.quat;
  }

  setPose(id: number, x: number, y: number, z: number, yaw: number): void {
    const c = this.others.get(id);
    if (!c) return;
    c.setTranslation({ x, y, z });
    c.setRotation(this.yawQuat(yaw));
  }

  setPlayerPose(x: number, y: number, z: number, yaw: number): void {
    if (!this.player) return;
    this.player.setTranslation({ x, y, z });
    this.player.setRotation(this.yawQuat(yaw));
  }

  /** Update broad phase and gather player contacts. */
  queryPlayer(out: ContactResult[]): number {
    out.length = 0;
    if (!this.player) return 0;
    this.world.step();
    const player = this.player;
    this.world.intersectionsWithShape(player.translation(), player.rotation(), player.shape, (other) => {
      if (other.handle === player.handle) return true;
      const id = this.handleToId.get(other.handle);
      if (id === undefined) return true;
      const contact = player.contactCollider(other, 0.0);
      if (contact && contact.distance < 0) {
        // normal1 points out of the player toward the other; we want the reverse.
        out.push({
          id,
          nx: -contact.normal1.x,
          nz: -contact.normal1.z,
          depth: -contact.distance,
          px: contact.point1.x,
          py: contact.point1.y,
          pz: contact.point1.z,
        });
      }
      return true;
    });
    return out.length;
  }

  dispose(): void {
    this.world.free();
  }
}
