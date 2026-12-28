import { MapSchema, Schema, type } from "@colyseus/schema";
import { PLAYER_MAX_HP, ROUND_DURATION_S } from "./constants.js";

export class PlayerState extends Schema {
  @type("string") id: string = "";
  @type("string") name: string = "Courier";
  @type("uint8") slot: number = 0; // 0 = Cobalt (P1), 1 = Amber (P2)

  // Transform (world meters; feet rest on y = 0 when grounded)
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  @type("number") z: number = 0;
  @type("number") vx: number = 0;
  @type("number") vy: number = 0;
  @type("number") vz: number = 0;
  @type("number") yaw: number = 0;

  // Reconciliation cursor
  @type("uint32") lastProcessedSeq: number = 0;

  // Combat & Match Stats
  @type("number") hp: number = PLAYER_MAX_HP;
  @type("uint8") roundsWon: number = 0;
  @type("boolean") alive: boolean = true;
  @type("boolean") readyRematch: boolean = false;

  // Kit state & cooldowns (seconds remaining)
  @type("number") ultCharge: number = 0;
  @type("uint8") comboCount: number = 0;
  @type("number") meleeCd: number = 0;
  @type("number") dashCd: number = 0;
  @type("number") parcelCd: number = 0;
  @type("number") wallKickCd: number = 0;
  @type("number") wallKickWindow: number = 0;
  @type("number") speedBuffTimer: number = 0;
  @type("number") stunTimer: number = 0;

  // Active action flags (used for animation & visuals)
  @type("boolean") isDashing: boolean = false;
  @type("boolean") isVaulting: boolean = false;
  @type("boolean") isGrappling: boolean = false;
  @type("boolean") isShoved: boolean = false;

  // Active grapple tether target for continuous line rendering
  @type("number") grappleX: number = 0;
  @type("number") grappleY: number = 0;
  @type("number") grappleZ: number = 0;
}

export class ProjectileState extends Schema {
  @type("string") id: string = "";
  @type("string") ownerId: string = "";
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  @type("number") z: number = 0;
  @type("number") dirX: number = 0;
  @type("number") dirZ: number = 0;
}

export class DuelRoomState extends Schema {
  @type("string") phase: string = "waiting";
  @type("uint8") roundNumber: number = 1;
  @type("number") phaseTimer: number = 0;
  @type("number") roundTimer: number = ROUND_DURATION_S;
  @type("string") roundWinnerId: string = "";
  @type("string") roundEndReason: string = "";
  @type("string") matchWinnerId: string = "";
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
  @type({ map: ProjectileState }) projectiles = new MapSchema<ProjectileState>();
}
