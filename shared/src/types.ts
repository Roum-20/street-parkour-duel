export type ObstacleKind = "low_crate" | "low_ac" | "tall_pillar";

export interface ObstacleDef {
  id: string;
  kind: ObstacleKind;
  label: string;
  /** Center X in world meters */
  x: number;
  /** Center Z in world meters */
  z: number;
  /** Full width along X */
  w: number;
  /** Full height along Y (top = h) */
  h: number;
  /** Full depth along Z */
  d: number;
}

export type MatchPhase =
  | "waiting"
  | "countdown"
  | "playing"
  | "round_over"
  | "match_over";

export type RoundEndReason = "ko" | "ring_out" | "timeout" | "draw" | "forfeit" | "";

export interface ClientInputMessage {
  seq: number;
  moveX: number;
  moveZ: number;
  aimYaw: number;
  aimX: number;
  aimZ: number;
  attack: boolean;
  dash: boolean;
  parcel: boolean;
  ult: boolean;
}

export interface GrappleTarget {
  obstacle: ObstacleDef;
  /** Point on obstacle surface where the grapple hook latches */
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  /** Player landing destination (x, y, z) where the 3m shockwave fires */
  landX: number;
  landY: number;
  landZ: number;
  distance: number;
}

export type VfxEventType =
  | "melee_swing"
  | "hit"
  | "dash_start"
  | "vault"
  | "wall_kick_ready"
  | "wall_kick"
  | "parcel_fire"
  | "wall_slam"
  | "grapple_start"
  | "grapple_fizzle"
  | "shockwave"
  | "ring_out"
  | "ko";

export interface VfxEventMessage {
  type: VfxEventType;
  actorId?: string;
  targetId?: string;
  x: number;
  y: number;
  z: number;
  x2?: number;
  y2?: number;
  z2?: number;
  yaw?: number;
  radius?: number;
  damage?: number;
  combo?: number;
  isFinisher?: boolean;
  isBonus?: boolean;
  text?: string;
}
