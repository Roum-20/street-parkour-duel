import {
  ARENA_HALF,
  ARENA_OBSTACLES,
  GRAPPLE_CONE_COS,
  GRAPPLE_MAX_RANGE,
  PLAYER_RADIUS,
  VAULT_MAX_HEIGHT,
} from "./constants.js";
import type { GrappleTarget, ObstacleDef } from "./types.js";

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function normalize2D(x: number, z: number): { x: number; z: number; len: number } {
  const len = Math.hypot(x, z);
  if (len < 1e-6) return { x: 0, z: 0, len: 0 };
  return { x: x / len, z: z / len, len };
}

export function isLowObstacle(obs: ObstacleDef): boolean {
  return obs.h <= VAULT_MAX_HEIGHT;
}

export function isInsideArenaXZ(x: number, z: number, margin = 0): boolean {
  return Math.abs(x) <= ARENA_HALF + margin && Math.abs(z) <= ARENA_HALF + margin;
}

export interface ObstacleHitResult {
  obstacle: ObstacleDef;
  nx: number;
  nz: number;
  overlap: number;
}

/**
 * Resolves a horizontal circle against all solid obstacles (ignoring any whose id is in `ignoreIds`,
 * or ignoring low obstacles when `ignoreLow` is true — e.g., during vault arc).
 */
export function resolveCircleObstacles(
  x: number,
  z: number,
  radius: number = PLAYER_RADIUS,
  options?: { ignoreLow?: boolean; ignoreIds?: Set<string> }
): { x: number; z: number; hits: ObstacleHitResult[] } {
  let cx = x;
  let cz = z;
  const hits: ObstacleHitResult[] = [];

  for (const obs of ARENA_OBSTACLES) {
    if (options?.ignoreLow && isLowObstacle(obs)) continue;
    if (options?.ignoreIds?.has(obs.id)) continue;

    const halfW = obs.w * 0.5;
    const halfD = obs.d * 0.5;
    const closestX = clamp(cx, obs.x - halfW, obs.x + halfW);
    const closestZ = clamp(cz, obs.z - halfD, obs.z + halfD);

    const dx = cx - closestX;
    const dz = cz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = radius - dist;
        cx += nx * overlap;
        cz += nz * overlap;
        hits.push({ obstacle: obs, nx, nz, overlap });
      } else {
        // Center is inside box: push out along shallowest axis
        const penX = halfW - Math.abs(cx - obs.x);
        const penZ = halfD - Math.abs(cz - obs.z);
        if (penX < penZ) {
          const nx = cx >= obs.x ? 1 : -1;
          const overlap = penX + radius;
          cx += nx * overlap;
          hits.push({ obstacle: obs, nx, nz: 0, overlap });
        } else {
          const nz = cz >= obs.z ? 1 : -1;
          const overlap = penZ + radius;
          cz += nz * overlap;
          hits.push({ obstacle: obs, nx: 0, nz, overlap });
        }
      }
    }
  }

  return { x: cx, z: cz, hits };
}

/**
 * Checks whether a point (projectile) intersects any obstacle tall enough to block `y`.
 */
export function hitTestPointObstacles(
  x: number,
  y: number,
  z: number,
  radius: number
): ObstacleDef | null {
  for (const obs of ARENA_OBSTACLES) {
    if (y > obs.h + radius) continue;
    const halfW = obs.w * 0.5;
    const halfD = obs.d * 0.5;
    const closestX = clamp(x, obs.x - halfW, obs.x + halfW);
    const closestZ = clamp(z, obs.z - halfD, obs.z + halfD);
    const dx = x - closestX;
    const dz = z - closestZ;
    if (dx * dx + dz * dz <= radius * radius) {
      return obs;
    }
  }
  return null;
}

/**
 * Shared grapple target selector for Rush-Hour Shortcut (Ultimate).
 * Used identically on the server (authoritative) and client (live aim reticle telegraph).
 */
export function findGrappleTarget(
  originX: number,
  originZ: number,
  aimDirX: number,
  aimDirZ: number,
  maxRange: number = GRAPPLE_MAX_RANGE
): GrappleTarget | null {
  const dir = normalize2D(aimDirX, aimDirZ);
  if (dir.len === 0) return null;

  let best: GrappleTarget | null = null;
  let bestScore = Infinity;

  for (const obs of ARENA_OBSTACLES) {
    const halfW = obs.w * 0.5;
    const halfD = obs.d * 0.5;
    const closestX = clamp(originX, obs.x - halfW, obs.x + halfW);
    const closestZ = clamp(originZ, obs.z - halfD, obs.z + halfD);

    const toX = closestX - originX;
    const toZ = closestZ - originZ;
    const dist = Math.hypot(toX, toZ);

    // Also allow targeting via obstacle center if player is standing right on the edge
    if (dist > maxRange || dist < 1.2) continue;

    const toNormX = toX / dist;
    const toNormZ = toZ / dist;

    const centerToX = obs.x - originX;
    const centerToZ = obs.z - originZ;
    const centerDist = Math.hypot(centerToX, centerToZ);
    const centerDot =
      centerDist > 1e-4 ? (centerToX / centerDist) * dir.x + (centerToZ / centerDist) * dir.z : 1;
    const surfaceDot = toNormX * dir.x + toNormZ * dir.z;
    const bestDot = Math.max(surfaceDot, centerDot);

    if (bestDot < GRAPPLE_CONE_COS) continue;

    // Score favors tight angular alignment, then proximity
    const anglePenalty = (1 - bestDot) * 14.0;
    const score = anglePenalty + dist * 0.25;

    if (score < bestScore) {
      bestScore = score;
      const anchorY = isLowObstacle(obs) ? obs.h + 0.05 : 2.15;

      // Landing position: just in front of tall pillars, or right on the far side / top edge of low crates
      let landX: number;
      let landZ: number;
      let landY = 0;

      if (isLowObstacle(obs)) {
        // Vault over low crate center slightly toward player side for crisp shockwave
        landX = clamp(obs.x - toNormX * (PLAYER_RADIUS + 0.1), -ARENA_HALF + 0.7, ARENA_HALF - 0.7);
        landZ = clamp(obs.z - toNormZ * (PLAYER_RADIUS + 0.1), -ARENA_HALF + 0.7, ARENA_HALF - 0.7);
        landY = obs.h; // land on top of the waist-high obstacle, then drop smoothly if stepping off
      } else {
        // Pull straight to front face of tall pillar
        landX = closestX - toNormX * (PLAYER_RADIUS + 0.35);
        landZ = closestZ - toNormZ * (PLAYER_RADIUS + 0.35);
        landY = 0;
      }

      // Ensure landing position doesn't end up inside any obstacle if tall pillar
      if (!isLowObstacle(obs)) {
        const resolved = resolveCircleObstacles(landX, landZ, PLAYER_RADIUS);
        landX = resolved.x;
        landZ = resolved.z;
      }

      best = {
        obstacle: obs,
        anchorX: closestX,
        anchorY,
        anchorZ: closestZ,
        landX,
        landY,
        landZ,
        distance: dist,
      };
    }
  }

  return best;
}

/**
 * Computes the supporting floor height at (x, z) given current feet height `feetY`.
 * Returns `null` if off the 24x24 arena platform (drop-off edge).
 */
export function getSupportHeightAt(x: number, z: number, feetY: number): number | null {
  if (!isInsideArenaXZ(x, z, PLAYER_RADIUS * 0.35)) {
    return null;
  }

  let bestH = 0;
  for (const obs of ARENA_OBSTACLES) {
    if (!isLowObstacle(obs)) continue;
    const halfW = obs.w * 0.5 + PLAYER_RADIUS * 0.3;
    const halfD = obs.d * 0.5 + PLAYER_RADIUS * 0.3;
    if (Math.abs(x - obs.x) <= halfW && Math.abs(z - obs.z) <= halfD) {
      if (feetY >= obs.h - 0.35) {
        bestH = Math.max(bestH, obs.h);
      }
    }
  }

  return bestH;
}
