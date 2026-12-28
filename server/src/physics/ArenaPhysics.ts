import RAPIER from "@dimforge/rapier3d-compat";
import {
  ARENA_FLOOR_THICKNESS,
  ARENA_OBSTACLES,
  ARENA_SIZE,
  FIXED_DT,
  GRAVITY,
  PLAYER_CAPSULE_HALF_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  isLowObstacle,
  type ObstacleDef,
} from "@spd/shared";

export interface ObstacleContact {
  obstacle: ObstacleDef;
  nx: number;
  ny: number;
  nz: number;
}

export interface MoveResult {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
  obstacleHits: ObstacleContact[];
}

interface PlayerPhysicsHandle {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
}

/**
 * Authoritative Rapier3D physics wrapper for Street Parkour Duel.
 * Coordinates use feet position on Y (capsule center = feetY + PLAYER_HEIGHT / 2).
 */
export class ArenaPhysics {
  public readonly world: RAPIER.World;
  private readonly floorColliderHandle: number;
  private readonly obstacleByCollider = new Map<number, ObstacleDef>();
  private readonly players = new Map<string, PlayerPhysicsHandle>();
  private readonly playerIdByCollider = new Map<number, string>();

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = FIXED_DT;

    // 24m x 24m rooftop floor with top surface at Y = 0 and open drop-off edges
    const floorBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -ARENA_FLOOR_THICKNESS * 0.5, 0)
    );
    const floorCollider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        ARENA_SIZE * 0.5,
        ARENA_FLOOR_THICKNESS * 0.5,
        ARENA_SIZE * 0.5
      ),
      floorBody
    );
    this.floorColliderHandle = floorCollider.handle;

    // 5 Arena obstacles: 3 low vaultable (1.0m) and 2 tall pillars (3.5m)
    for (const obs of ARENA_OBSTACLES) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(obs.x, obs.h * 0.5, obs.z)
      );
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(obs.w * 0.5, obs.h * 0.5, obs.d * 0.5),
        body
      );
      this.obstacleByCollider.set(collider.handle, obs);
    }

    this.world.step();
  }

  public addPlayer(id: string, x: number, y: number, z: number): void {
    this.removePlayer(id);

    const centerY = y + PLAYER_HEIGHT * 0.5;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, centerY, z)
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_RADIUS),
      body
    );

    const controller = this.world.createCharacterController(0.02);
    controller.setApplyImpulsesToDynamicBodies(false);
    controller.setSlideEnabled(true);
    controller.enableSnapToGround(0.28);
    // Do NOT autostep up 1.0m obstacles; players must Vault Dash or Grapple over them
    controller.disableAutostep();

    this.players.set(id, { body, collider, controller });
    this.playerIdByCollider.set(collider.handle, id);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  public removePlayer(id: string): void {
    const handle = this.players.get(id);
    if (!handle) return;
    this.playerIdByCollider.delete(handle.collider.handle);
    this.world.removeCharacterController(handle.controller);
    this.world.removeRigidBody(handle.body);
    this.players.delete(id);
  }

  public teleportPlayer(id: string, x: number, y: number, z: number): void {
    const handle = this.players.get(id);
    if (!handle) return;
    handle.body.setTranslation({ x, y: y + PLAYER_HEIGHT * 0.5, z }, true);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  public movePlayer(
    id: string,
    dx: number,
    dy: number,
    dz: number,
    options?: {
      ignoreLowObstacles?: boolean;
      ignoreAllObstacles?: boolean;
      ignoreOtherPlayers?: boolean;
    }
  ): MoveResult {
    const handle = this.players.get(id);
    if (!handle) {
      return { x: 0, y: 0, z: 0, grounded: false, obstacleHits: [] };
    }

    const ignoreLow = Boolean(options?.ignoreLowObstacles);
    const ignoreAll = Boolean(options?.ignoreAllObstacles);
    const ignorePlayers = options?.ignoreOtherPlayers ?? true;

    handle.controller.computeColliderMovement(
      handle.collider,
      { x: dx, y: dy, z: dz },
      undefined,
      undefined,
      (collider: RAPIER.Collider) => {
        if (collider.handle === handle.collider.handle) return false;
        if (ignorePlayers && this.playerIdByCollider.has(collider.handle)) return false;

        const obs = this.obstacleByCollider.get(collider.handle);
        if (obs) {
          if (ignoreAll) return false;
          if (ignoreLow && isLowObstacle(obs)) return false;
        }

        return true;
      }
    );

    const moved = handle.controller.computedMovement();
    const current = handle.body.translation();
    const nextX = current.x + moved.x;
    const nextY = current.y + moved.y;
    const nextZ = current.z + moved.z;

    handle.body.setTranslation({ x: nextX, y: nextY, z: nextZ }, true);

    const obstacleHits: ObstacleContact[] = [];
    const seenIds = new Set<string>();
    const count = handle.controller.numComputedCollisions();

    for (let i = 0; i < count; i++) {
      const col = handle.controller.computedCollision(i);
      if (!col || !col.collider) continue;
      if (col.collider.handle === this.floorColliderHandle) continue;

      const obs = this.obstacleByCollider.get(col.collider.handle);
      if (!obs) continue;

      const normal = col.normal1;
      if (!normal) continue;

      // Only record predominantly lateral (wall/side) impacts, ignoring landing on top face
      const horizontalLen = Math.hypot(normal.x, normal.z);
      if (horizontalLen < 0.5) continue;

      if (!seenIds.has(obs.id)) {
        seenIds.add(obs.id);
        obstacleHits.push({
          obstacle: obs,
          nx: normal.x / horizontalLen,
          ny: normal.y,
          nz: normal.z / horizontalLen,
        });
      }
    }

    return {
      x: nextX,
      y: nextY - PLAYER_HEIGHT * 0.5,
      z: nextZ,
      grounded: handle.controller.computedGrounded(),
      obstacleHits,
    };
  }

  /**
   * Authoritative Rapier raycast used for Parcel Sling / obstacle checks.
   */
  public raycastObstacle(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): { obstacle: ObstacleDef; x: number; y: number; z: number; toi: number } | null {
    const ray = new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
    const hit = this.world.castRay(ray, maxDist, true, undefined, undefined, undefined, undefined, (c) =>
      this.obstacleByCollider.has(c.handle)
    );
    if (!hit) return null;
    const obs = this.obstacleByCollider.get(hit.collider.handle);
    if (!obs) return null;
    const pt = ray.pointAt(hit.timeOfImpact);
    return { obstacle: obs, x: pt.x, y: pt.y, z: pt.z, toi: hit.timeOfImpact };
  }

  public step(): void {
    this.world.step();
  }

  public dispose(): void {
    this.world.free();
  }
}
