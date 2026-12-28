import type { ObstacleDef } from "./types.js";

// --- Simulation & Networking ---
export const TICK_RATE = 30;
export const FIXED_DT = 1 / TICK_RATE;
export const PATCH_RATE_MS = 1000 / TICK_RATE;
export const DEFAULT_SERVER_PORT = 2567;
export const ROOM_NAME = "duel_room";

// --- Match Flow (Best of 3) ---
export const MAX_PLAYERS = 2;
export const ROUNDS_TO_WIN = 2;
export const MAX_ROUNDS = 5;
export const ROUND_DURATION_S = 60;
export const COUNTDOWN_DURATION_S = 3;
export const ROUND_OVER_DURATION_S = 2.8;

// --- Arena Dimensions ---
export const ARENA_SIZE = 24;
export const ARENA_HALF = ARENA_SIZE / 2; // 12m from center to each edge
export const ARENA_FLOOR_THICKNESS = 1.6;
export const RING_OUT_Y = -2.0;
export const GRAVITY = 26.0;

// --- Player Physics & Stats ---
export const PLAYER_MAX_HP = 100;
export const PLAYER_RADIUS = 0.45;
export const PLAYER_HEIGHT = 1.75;
export const PLAYER_CAPSULE_HALF_HEIGHT = (PLAYER_HEIGHT - PLAYER_RADIUS * 2) / 2; // 0.425
export const PLAYER_BASE_SPEED = 7.0;
export const PLAYER_GROUND_ACCEL = 42.0;
export const PLAYER_GROUND_Y = 0;

export const SPAWN_POINTS: ReadonlyArray<{ x: number; z: number; yaw: number }> = [
  { x: -8.2, z: -6.2, yaw: Math.atan2(8.2, 6.2) },
  { x: 8.2, z: 6.2, yaw: Math.atan2(-8.2, -6.2) },
];

// --- Obstacles (3 low waist-high @ 1.0m, 2 tall pillars @ 3.5m) ---
export const VAULT_MAX_HEIGHT = 1.2;

export const ARENA_OBSTACLES: ReadonlyArray<ObstacleDef> = [
  // 3 low waist-high vaultable obstacles (height = 1.0m <= 1.2m)
  {
    id: "crate_center",
    kind: "low_crate",
    label: "Dispatch Crate",
    x: 0.0,
    z: 0.0,
    w: 2.8,
    h: 1.0,
    d: 1.6,
  },
  {
    id: "ac_west",
    kind: "low_ac",
    label: "AC Unit West",
    x: -5.0,
    z: -3.5,
    w: 2.6,
    h: 1.0,
    d: 1.8,
  },
  {
    id: "ac_east",
    kind: "low_ac",
    label: "AC Unit East",
    x: 5.0,
    z: 3.5,
    w: 2.6,
    h: 1.0,
    d: 1.8,
  },
  // 2 tall concrete pillars (height = 3.5m) — block movement & trigger wall-slam stuns
  {
    id: "pillar_sw",
    kind: "tall_pillar",
    label: "South-West Pillar",
    x: -4.8,
    z: 4.2,
    w: 1.9,
    h: 3.5,
    d: 1.9,
  },
  {
    id: "pillar_ne",
    kind: "tall_pillar",
    label: "North-East Pillar",
    x: 4.8,
    z: -4.2,
    w: 1.9,
    h: 3.5,
    d: 1.9,
  },
];

// --- Character Kit: The Street Parkour Courier ---

// Passive: Wall-Kick Reflex
export const WALL_KICK_WINDOW_S = 0.8;
export const WALL_KICK_COOLDOWN_S = 6.0;
export const WALL_KICK_DISTANCE = 4.6;
export const WALL_KICK_DURATION_S = 0.2;

// Basic Attack (Left Click): Strap Swing
export const MELEE_COOLDOWN_S = 0.35;
export const MELEE_RANGE = 2.2;
export const MELEE_ARC_DEG = 120;
export const MELEE_COS_HALF_ARC = Math.cos(((MELEE_ARC_DEG / 2) * Math.PI) / 180); // 0.5
export const MELEE_DAMAGE = 12;
export const MELEE_FINISHER_DAMAGE = 18;
export const MELEE_FINISHER_COMBO = 3;
export const MELEE_COMBO_RESET_S = 1.9;
export const MELEE_FINISHER_KNOCKBACK_DIST = 2.0;
export const MELEE_FINISHER_KNOCKBACK_DURATION_S = 0.16;

// Ability 1 (Space / Shift): Vault Dash
export const DASH_COOLDOWN_S = 4.0;
export const DASH_DISTANCE = 5.0;
export const DASH_DURATION_S = 0.22;
export const DASH_SPEED = DASH_DISTANCE / DASH_DURATION_S;
export const VAULT_SPEED_BUFF_MULT = 1.3; // +30% move speed
export const VAULT_SPEED_BUFF_DURATION_S = 1.5;
export const VAULT_HOP_HEIGHT = 1.48;
export const VAULT_DURATION_S = 0.32;

// Ability 2 (E): Parcel Sling
export const PARCEL_COOLDOWN_S = 6.0;
export const PARCEL_DAMAGE = 20;
export const PARCEL_SPEED = 22.0;
export const PARCEL_RADIUS = 0.35;
export const PARCEL_MAX_RANGE = 16.0;
export const PARCEL_SPAWN_HEIGHT = 1.12; // clears 1.0m low crates, blocked by 3.5m tall pillars
export const PARCEL_SHOVE_DISTANCE = 3.5;
export const PARCEL_SHOVE_DURATION_S = 0.24;
export const WALL_SLAM_STUN_S = 0.6;
export const WALL_SLAM_BONUS_DAMAGE = 10;

// Ultimate (R): Rush-Hour Shortcut
export const ULT_MAX_CHARGE = 100;
export const ULT_CHARGE_PER_DMG_DEALT = 1.25;
export const ULT_CHARGE_PER_DMG_TAKEN = 0.85;
export const GRAPPLE_MAX_RANGE = 10.0;
export const GRAPPLE_CONE_COS = Math.cos((28 * Math.PI) / 180);
export const GRAPPLE_PULL_SPEED = 26.0;
export const GRAPPLE_SHOCKWAVE_RADIUS = 3.0;
export const GRAPPLE_SHOCKWAVE_DAMAGE = 25;
export const GRAPPLE_POPUP_VY = 7.6;
export const GRAPPLE_OUTWARD_KNOCK_SPEED = 4.2;

// --- Message Names ---
export const MSG_INPUT = "input";
export const MSG_REMATCH = "rematch";
export const MSG_VFX = "vfx";
