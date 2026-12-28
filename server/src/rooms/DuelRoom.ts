import { Room, type Client } from "@colyseus/core";
import {
  COUNTDOWN_DURATION_S,
  DASH_COOLDOWN_S,
  DASH_DURATION_S,
  DASH_SPEED,
  DuelRoomState,
  FIXED_DT,
  GRAPPLE_OUTWARD_KNOCK_SPEED,
  GRAPPLE_POPUP_VY,
  GRAPPLE_PULL_SPEED,
  GRAPPLE_SHOCKWAVE_DAMAGE,
  GRAPPLE_SHOCKWAVE_RADIUS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MELEE_COMBO_RESET_S,
  MELEE_COOLDOWN_S,
  MELEE_COS_HALF_ARC,
  MELEE_DAMAGE,
  MELEE_FINISHER_COMBO,
  MELEE_FINISHER_DAMAGE,
  MELEE_FINISHER_KNOCKBACK_DIST,
  MELEE_FINISHER_KNOCKBACK_DURATION_S,
  MELEE_RANGE,
  MSG_INPUT,
  MSG_REMATCH,
  MSG_VFX,
  PARCEL_COOLDOWN_S,
  PARCEL_DAMAGE,
  PARCEL_MAX_RANGE,
  PARCEL_RADIUS,
  PARCEL_SHOVE_DISTANCE,
  PARCEL_SHOVE_DURATION_S,
  PARCEL_SPAWN_HEIGHT,
  PARCEL_SPEED,
  PATCH_RATE_MS,
  PLAYER_MAX_HP,
  PLAYER_BASE_SPEED,
  PLAYER_RADIUS,
  PlayerState,
  ProjectileState,
  RING_OUT_Y,
  ROUND_DURATION_S,
  ROUND_OVER_DURATION_S,
  ROUNDS_TO_WIN,
  SPAWN_POINTS,
  ULT_CHARGE_PER_DMG_DEALT,
  ULT_CHARGE_PER_DMG_TAKEN,
  ULT_MAX_CHARGE,
  VAULT_DURATION_S,
  VAULT_HOP_HEIGHT,
  VAULT_SPEED_BUFF_DURATION_S,
  VAULT_SPEED_BUFF_MULT,
  WALL_KICK_COOLDOWN_S,
  WALL_KICK_DISTANCE,
  WALL_KICK_DURATION_S,
  WALL_KICK_WINDOW_S,
  WALL_SLAM_BONUS_DAMAGE,
  WALL_SLAM_STUN_S,
  clamp,
  findGrappleTarget,
  GRAVITY,
  hitTestPointObstacles,
  isLowObstacle,
  normalize2D,
  type ClientInputMessage,
  type MatchPhase,
  type RoundEndReason,
  type VfxEventMessage,
} from "@spd/shared";
import { ArenaPhysics } from "../physics/ArenaPhysics.js";

interface DashMotion {
  dirX: number;
  dirZ: number;
  speed: number;
  timer: number;
  isWallKick: boolean;
}

interface VaultMotion {
  dirX: number;
  dirZ: number;
  speed: number;
  elapsed: number;
  duration: number;
  startY: number;
  obstacleId: string;
}

interface ShoveMotion {
  dirX: number;
  dirZ: number;
  speed: number;
  timer: number;
  canWallSlam: boolean;
  attackerId: string;
}

interface GrappleMotion {
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  elapsed: number;
  duration: number;
}

interface PlayerRuntime {
  input: ClientInputMessage;
  queuedAttack: boolean;
  queuedDash: boolean;
  queuedParcel: boolean;
  queuedUlt: boolean;
  comboResetTimer: number;
  wallKickNormalX: number;
  wallKickNormalZ: number;
  grounded: boolean;
  dash: DashMotion | null;
  vault: VaultMotion | null;
  shove: ShoveMotion | null;
  grapple: GrappleMotion | null;
  knockVx: number;
  knockVz: number;
}

interface ProjectileRuntime {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  traveled: number;
}

export class DuelRoom extends Room<DuelRoomState> {
  public maxClients = MAX_PLAYERS;

  private physics!: ArenaPhysics;
  private runtimes = new Map<string, PlayerRuntime>();
  private projectiles = new Map<string, ProjectileRuntime>();
  private projectileSeq = 0;

  onCreate(): void {
    this.setState(new DuelRoomState());
    this.physics = new ArenaPhysics();
    this.setPatchRate(PATCH_RATE_MS);

    this.onMessage(MSG_INPUT, (client, raw: Partial<ClientInputMessage>) => {
      const rt = this.runtimes.get(client.sessionId);
      if (!rt || typeof raw !== "object" || raw === null) return;

      const seq = Number.isFinite(raw.seq) ? Math.max(rt.input.seq, Math.floor(raw.seq!)) : rt.input.seq;
      const moveX = Number.isFinite(raw.moveX) ? clamp(raw.moveX!, -1, 1) : 0;
      const moveZ = Number.isFinite(raw.moveZ) ? clamp(raw.moveZ!, -1, 1) : 0;
      const aimYaw = Number.isFinite(raw.aimYaw) ? raw.aimYaw! : rt.input.aimYaw;
      const aimX = Number.isFinite(raw.aimX) ? raw.aimX! : 0;
      const aimZ = Number.isFinite(raw.aimZ) ? raw.aimZ! : 0;

      rt.input = {
        seq,
        moveX,
        moveZ,
        aimYaw,
        aimX,
        aimZ,
        attack: Boolean(raw.attack),
        dash: Boolean(raw.dash),
        parcel: Boolean(raw.parcel),
        ult: Boolean(raw.ult),
      };

      // Buffer edge-triggered inputs so quick taps between 30Hz ticks are never dropped
      if (raw.attack) rt.queuedAttack = true;
      if (raw.dash) rt.queuedDash = true;
      if (raw.parcel) rt.queuedParcel = true;
      if (raw.ult) rt.queuedUlt = true;
    });

    this.onMessage(MSG_REMATCH, (client) => {
      if (this.state.phase !== "match_over") return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      p.readyRematch = true;

      const allReady =
        this.state.players.size === MAX_PLAYERS &&
        Array.from(this.state.players.values()).every((pl) => pl.readyRematch);
      if (allReady) {
        this.startNewMatch();
      }
    });

    this.setSimulationInterval(() => {
      this.fixedTick(FIXED_DT);
    }, PATCH_RATE_MS);
  }

  onJoin(client: Client, options?: { name?: string }): void {
    const usedSlots = new Set(Array.from(this.state.players.values()).map((p) => p.slot));
    const slot = usedSlots.has(0) ? 1 : 0;
    const spawn = SPAWN_POINTS[slot] ?? SPAWN_POINTS[0];

    const player = new PlayerState();
    player.id = client.sessionId;
    const cleanName =
      typeof options?.name === "string" && options.name.trim().length > 0
        ? options.name.trim().slice(0, 16)
        : slot === 0
          ? "Cobalt"
          : "Amber";
    player.name = cleanName;
    player.slot = slot;
    player.x = spawn.x;
    player.y = 0;
    player.z = spawn.z;
    player.yaw = spawn.yaw;
    player.hp = PLAYER_MAX_HP;

    this.state.players.set(client.sessionId, player);
    this.runtimes.set(client.sessionId, this.createRuntime(spawn.yaw));
    this.physics.addPlayer(client.sessionId, spawn.x, 0, spawn.z);

    if (this.state.players.size === MAX_PLAYERS) {
      this.lock();
      this.startNewMatch();
    } else {
      this.setPhase("waiting", 0);
    }
  }

  onLeave(client: Client): void {
    const id = client.sessionId;
    this.state.players.delete(id);
    this.runtimes.delete(id);
    this.physics.removePlayer(id);
    this.clearProjectiles();

    if (this.state.players.size === 1) {
      const remaining = Array.from(this.state.players.values())[0];
      if (
        this.state.phase === "playing" ||
        this.state.phase === "countdown" ||
        this.state.phase === "round_over"
      ) {
        this.state.roundWinnerId = remaining.id;
        this.state.roundEndReason = "forfeit";
        this.state.matchWinnerId = remaining.id;
        this.setPhase("match_over", 0);
      } else {
        this.setPhase("waiting", 0);
      }
      void this.unlock();
    } else if (this.state.players.size === 0) {
      this.setPhase("waiting", 0);
      void this.unlock();
    }
  }

  onDispose(): void {
    this.physics?.dispose();
  }

  // --- Match Lifecycle ---

  private createRuntime(yaw: number): PlayerRuntime {
    return {
      input: {
        seq: 0,
        moveX: 0,
        moveZ: 0,
        aimYaw: yaw,
        aimX: 0,
        aimZ: 0,
        attack: false,
        dash: false,
        parcel: false,
        ult: false,
      },
      queuedAttack: false,
      queuedDash: false,
      queuedParcel: false,
      queuedUlt: false,
      comboResetTimer: 0,
      wallKickNormalX: 0,
      wallKickNormalZ: 0,
      grounded: true,
      dash: null,
      vault: null,
      shove: null,
      grapple: null,
      knockVx: 0,
      knockVz: 0,
    };
  }

  private setPhase(phase: MatchPhase, timer: number): void {
    this.state.phase = phase;
    this.state.phaseTimer = timer;
  }

  private startNewMatch(): void {
    this.state.roundNumber = 1;
    this.state.roundWinnerId = "";
    this.state.roundEndReason = "";
    this.state.matchWinnerId = "";

    for (const p of this.state.players.values()) {
      p.roundsWon = 0;
      p.ultCharge = 0;
      p.readyRematch = false;
    }

    this.resetForRound();
    this.setPhase("countdown", COUNTDOWN_DURATION_S);
  }

  private resetForRound(): void {
    this.clearProjectiles();
    this.state.roundTimer = ROUND_DURATION_S;
    this.state.roundWinnerId = "";
    this.state.roundEndReason = "";

    for (const p of this.state.players.values()) {
      const spawn = SPAWN_POINTS[p.slot] ?? SPAWN_POINTS[0];
      p.x = spawn.x;
      p.y = 0;
      p.z = spawn.z;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.yaw = spawn.yaw;
      p.hp = PLAYER_MAX_HP;
      p.alive = true;
      p.comboCount = 0;
      p.meleeCd = 0;
      p.dashCd = 0;
      p.parcelCd = 0;
      p.wallKickCd = 0;
      p.wallKickWindow = 0;
      p.speedBuffTimer = 0;
      p.stunTimer = 0;
      p.isDashing = false;
      p.isVaulting = false;
      p.isGrappling = false;
      p.isShoved = false;
      p.grappleX = 0;
      p.grappleY = 0;
      p.grappleZ = 0;

      const rt = this.runtimes.get(p.id);
      if (rt) {
        rt.queuedAttack = false;
        rt.queuedDash = false;
        rt.queuedParcel = false;
        rt.queuedUlt = false;
        rt.comboResetTimer = 0;
        rt.grounded = true;
        rt.dash = null;
        rt.vault = null;
        rt.shove = null;
        rt.grapple = null;
        rt.knockVx = 0;
        rt.knockVz = 0;
      }

      this.physics.teleportPlayer(p.id, spawn.x, 0, spawn.z);
    }
  }

  private endRound(winnerId: string, reason: RoundEndReason): void {
    if (this.state.phase !== "playing") return;

    this.state.roundWinnerId = winnerId;
    this.state.roundEndReason = reason;

    if (winnerId) {
      const winner = this.state.players.get(winnerId);
      if (winner) {
        winner.roundsWon += 1;
        if (winner.roundsWon >= ROUNDS_TO_WIN) {
          this.state.matchWinnerId = winnerId;
          this.setPhase("match_over", 0);
          return;
        }
      }
    }

    // Safety cap in case of consecutive draws
    if (this.state.roundNumber >= MAX_ROUNDS) {
      const [a, b] = Array.from(this.state.players.values());
      if (a && b) {
        const tieWinner = a.roundsWon !== b.roundsWon ? (a.roundsWon > b.roundsWon ? a : b) : a.hp >= b.hp ? a : b;
        this.state.matchWinnerId = tieWinner.id;
        this.setPhase("match_over", 0);
        return;
      }
    }

    this.setPhase("round_over", ROUND_OVER_DURATION_S);
  }

  // --- Authoritative Fixed Simulation Tick (30Hz) ---

  private fixedTick(dt: number): void {
    if (this.state.phase === "countdown") {
      this.state.phaseTimer = Math.max(0, this.state.phaseTimer - dt);
      // Allow players to rotate and aim during countdown for responsiveness
      for (const p of this.state.players.values()) {
        const rt = this.runtimes.get(p.id);
        if (rt) {
          p.yaw = rt.input.aimYaw;
          p.lastProcessedSeq = rt.input.seq;
          rt.queuedAttack = false;
          rt.queuedDash = false;
          rt.queuedParcel = false;
          rt.queuedUlt = false;
        }
      }
      if (this.state.phaseTimer <= 0) {
        this.setPhase("playing", 0);
      }
      return;
    }

    if (this.state.phase === "round_over") {
      this.state.phaseTimer = Math.max(0, this.state.phaseTimer - dt);
      if (this.state.phaseTimer <= 0) {
        this.state.roundNumber += 1;
        this.resetForRound();
        this.setPhase("countdown", COUNTDOWN_DURATION_S);
      }
      return;
    }

    if (this.state.phase !== "playing") {
      return;
    }

    // Update round clock
    this.state.roundTimer = Math.max(0, this.state.roundTimer - dt);
    if (this.state.roundTimer <= 0) {
      const players = Array.from(this.state.players.values());
      if (players.length === 2) {
        const [a, b] = players;
        if (a.hp > b.hp) this.endRound(a.id, "timeout");
        else if (b.hp > a.hp) this.endRound(b.id, "timeout");
        else this.endRound("", "draw");
      }
      return;
    }

    // Step all players
    for (const p of this.state.players.values()) {
      const rt = this.runtimes.get(p.id);
      if (!rt || !p.alive) continue;
      this.updatePlayer(p, rt, dt);
    }

    // Soft horizontal player-vs-player separation so fighters never stack cleanly
    this.separatePlayers();

    // Update linear Parcel Sling projectiles
    this.updateProjectiles(dt);

    // Sync Rapier query pipeline for next tick
    this.physics.step();

    // Check KO / Ring-out conditions
    for (const p of this.state.players.values()) {
      if (!p.alive) continue;
      if (p.y < RING_OUT_Y) {
        p.alive = false;
        p.hp = 0;
        this.emitVfx({
          type: "ring_out",
          targetId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          text: "RING OUT!",
        });
        const opponent = this.getOpponent(p.id);
        this.endRound(opponent?.id ?? "", "ring_out");
        return;
      }
    }
  }

  private updatePlayer(p: PlayerState, rt: PlayerRuntime, dt: number): void {
    // Tick timers
    p.meleeCd = Math.max(0, p.meleeCd - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.parcelCd = Math.max(0, p.parcelCd - dt);
    p.wallKickCd = Math.max(0, p.wallKickCd - dt);
    p.wallKickWindow = Math.max(0, p.wallKickWindow - dt);
    p.speedBuffTimer = Math.max(0, p.speedBuffTimer - dt);
    p.stunTimer = Math.max(0, p.stunTimer - dt);

    if (rt.comboResetTimer > 0) {
      rt.comboResetTimer = Math.max(0, rt.comboResetTimer - dt);
      if (rt.comboResetTimer <= 0) {
        p.comboCount = 0;
      }
    }

    const input = rt.input;
    const isStunned = p.stunTimer > 0;

    // Facing aims toward mouse ground raycast when not stunned/shoved
    if (!isStunned && !rt.shove) {
      p.yaw = input.aimYaw;
    }

    const aimDir = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };

    // Handle buffered abilities (respect stun & lockouts)
    if (!isStunned && !rt.shove && !rt.grapple) {
      // Passive: Wall-Kick Reflex takes priority when pressing Space/Shift during the 0.8s window
      if (rt.queuedDash && p.wallKickWindow > 0 && p.wallKickCd <= 0) {
        this.activateWallKick(p, rt, aimDir.x, aimDir.z);
        rt.queuedDash = false;
      } else if (rt.queuedDash && p.dashCd <= 0 && !rt.dash && !rt.vault) {
        this.activateVaultDash(p, rt, aimDir.x, aimDir.z);
        rt.queuedDash = false;
      } else {
        rt.queuedDash = false;
      }

      if (rt.queuedUlt && p.ultCharge >= ULT_MAX_CHARGE) {
        this.activateRushHourShortcut(p, rt, aimDir.x, aimDir.z);
      }
      rt.queuedUlt = false;

      if (rt.queuedParcel && p.parcelCd <= 0) {
        this.activateParcelSling(p, aimDir.x, aimDir.z);
      }
      rt.queuedParcel = false;

      if (rt.queuedAttack && p.meleeCd <= 0) {
        this.activateStrapSwing(p, rt, aimDir.x, aimDir.z);
      }
      rt.queuedAttack = false;
    } else {
      rt.queuedAttack = false;
      rt.queuedDash = false;
      rt.queuedParcel = false;
      rt.queuedUlt = false;
    }

    // --- Movement Integration via Rapier Character Controller ---
    let desiredX = 0;
    let desiredY = 0;
    let desiredZ = 0;
    let ignoreLow = false;
    let ignoreAll = false;

    if (rt.grapple) {
      // Ultimate: rapid pull along tether to obstacle
      const g = rt.grapple;
      g.elapsed += dt;
      const t = clamp(g.elapsed / g.duration, 0, 1);
      const ease = 1 - Math.pow(1 - t, 2); // snappy ease-out arrival

      const arcLift = Math.sin(t * Math.PI) * 1.35;
      const targetX = g.startX + (g.targetX - g.startX) * ease;
      const targetY = g.startY + (g.targetY - g.startY) * ease + arcLift;
      const targetZ = g.startZ + (g.targetZ - g.startZ) * ease;

      desiredX = targetX - p.x;
      desiredY = targetY - p.y;
      desiredZ = targetZ - p.z;
      ignoreAll = true;
      p.vy = 0;

      const moved = this.physics.movePlayer(p.id, desiredX, desiredY, desiredZ, {
        ignoreAllObstacles: true,
        ignoreOtherPlayers: true,
      });
      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      p.vx = dt > 0 ? desiredX / dt : 0;
      p.vz = dt > 0 ? desiredZ / dt : 0;

      if (t >= 1) {
        this.finishGrappleShockwave(p, rt);
      }
    } else if (rt.vault) {
      // Vaulting smoothly over a low (height <= 1.2m) obstacle
      const v = rt.vault;
      v.elapsed += dt;
      const t = clamp(v.elapsed / v.duration, 0, 1);
      const prevT = clamp((v.elapsed - dt) / v.duration, 0, 1);

      const prevArc = Math.sin(prevT * Math.PI) * VAULT_HOP_HEIGHT;
      const nextArc = Math.sin(t * Math.PI) * VAULT_HOP_HEIGHT;

      desiredX = v.dirX * v.speed * dt;
      desiredZ = v.dirZ * v.speed * dt;
      desiredY = nextArc - prevArc;
      ignoreLow = true;

      const moved = this.physics.movePlayer(p.id, desiredX, desiredY, desiredZ, {
        ignoreLowObstacles: true,
        ignoreOtherPlayers: true,
      });

      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      p.vx = v.dirX * v.speed;
      p.vz = v.dirZ * v.speed;
      p.vy = dt > 0 ? desiredY / dt : 0;
      rt.grounded = false;

      // Also allow hitting a tall pillar mid-vault to open wall-kick window
      for (const hit of moved.obstacleHits) {
        if (!isLowObstacle(hit.obstacle) && p.wallKickCd <= 0) {
          this.openWallKickWindow(p, rt, hit.nx, hit.nz);
          rt.vault = null;
          p.isVaulting = false;
          break;
        }
      }

      if (t >= 1 && rt.vault) {
        rt.vault = null;
        p.isVaulting = false;
        p.vy = 0;
      }
    } else if (rt.shove) {
      // Knockback shove from Parcel Sling or melee finisher
      const s = rt.shove;
      s.timer -= dt;
      desiredX = s.dirX * s.speed * dt;
      desiredZ = s.dirZ * s.speed * dt;

      if (!rt.grounded) {
        p.vy -= GRAVITY * dt;
      } else {
        p.vy = -0.8;
      }
      desiredY = p.vy * dt;

      const moved = this.physics.movePlayer(p.id, desiredX, desiredY, desiredZ, {
        ignoreOtherPlayers: true,
      });

      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      p.vx = s.dirX * s.speed;
      p.vz = s.dirZ * s.speed;
      rt.grounded = moved.grounded;

      // Check Wall-Slam on tall pillar collision during Parcel Sling shove
      if (s.canWallSlam) {
        const pillarHit = moved.obstacleHits.find((h) => !isLowObstacle(h.obstacle));
        if (pillarHit) {
          rt.shove = null;
          p.isShoved = false;
          p.stunTimer = WALL_SLAM_STUN_S;
          p.vx = 0;
          p.vz = 0;
          this.applyDamage(s.attackerId, p.id, WALL_SLAM_BONUS_DAMAGE, {
            isBonus: true,
            text: "WALL SLAM!",
          });
          this.emitVfx({
            type: "wall_slam",
            actorId: s.attackerId,
            targetId: p.id,
            x: p.x - pillarHit.nx * PLAYER_RADIUS,
            y: p.y + 1.1,
            z: p.z - pillarHit.nz * PLAYER_RADIUS,
            damage: WALL_SLAM_BONUS_DAMAGE,
            text: "WALL SLAM!",
          });
        }
      }

      if (s.timer <= 0 && rt.shove) {
        rt.shove = null;
        p.isShoved = false;
      }
    } else if (rt.dash) {
      // Vault Dash or Wall-Kick launch
      const d = rt.dash;
      d.timer -= dt;
      desiredX = d.dirX * d.speed * dt;
      desiredZ = d.dirZ * d.speed * dt;
      if (!rt.grounded) {
        p.vy -= GRAVITY * dt;
      } else {
        p.vy = -0.8;
      }
      desiredY = p.vy * dt;

      const moved = this.physics.movePlayer(p.id, desiredX, desiredY, desiredZ, {
        ignoreOtherPlayers: true,
      });

      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      p.vx = d.dirX * d.speed;
      p.vz = d.dirZ * d.speed;
      rt.grounded = moved.grounded;

      if (moved.obstacleHits.length > 0) {
        const hit = moved.obstacleHits[0];

        // Passive: touching any wall/obstacle during Vault Dash opens 0.8s Wall-Kick Reflex window
        if (!d.isWallKick && p.wallKickCd <= 0) {
          this.openWallKickWindow(p, rt, hit.nx, hit.nz);
        }

        // Low obstacle (height <= 1.2m) automatically triggers Vault over + 30% move speed for 1.5s
        if (isLowObstacle(hit.obstacle)) {
          rt.dash = null;
          p.isDashing = false;
          this.startVault(p, rt, hit.obstacle.id, d.dirX, d.dirZ);
        } else {
          // Stop against tall pillar cleanly
          rt.dash = null;
          p.isDashing = false;
        }
      } else if (d.timer <= 0) {
        rt.dash = null;
        p.isDashing = false;
      }
    } else {
      // Standard grounded / airborne WASD movement
      const speedMult = p.speedBuffTimer > 0 ? VAULT_SPEED_BUFF_MULT : 1.0;
      const moveNorm = normalize2D(input.moveX, input.moveZ);
      const targetVx = isStunned ? 0 : moveNorm.x * PLAYER_BASE_SPEED * speedMult;
      const targetVz = isStunned ? 0 : moveNorm.z * PLAYER_BASE_SPEED * speedMult;

      // Decay residual airborne/shockwave knockback smoothly
      const knockDecay = rt.grounded ? 12.0 : 2.2;
      rt.knockVx *= Math.max(0, 1 - knockDecay * dt);
      rt.knockVz *= Math.max(0, 1 - knockDecay * dt);

      const totalVx = targetVx + rt.knockVx;
      const totalVz = targetVz + rt.knockVz;

      if (rt.grounded && p.vy <= 0) {
        p.vy = -1.2; // slight downward stick for crisp ground contact on edges
      } else {
        p.vy -= GRAVITY * dt;
      }

      desiredX = totalVx * dt;
      desiredY = p.vy * dt;
      desiredZ = totalVz * dt;

      const moved = this.physics.movePlayer(p.id, desiredX, desiredY, desiredZ, {
        ignoreLowObstacles: ignoreLow,
        ignoreAllObstacles: ignoreAll,
        ignoreOtherPlayers: true,
      });

      p.x = moved.x;
      p.y = moved.y;
      p.z = moved.z;
      p.vx = totalVx;
      p.vz = totalVz;
      rt.grounded = moved.grounded;

      if (rt.grounded && p.vy < 0) {
        p.vy = 0;
      }
    }

    p.lastProcessedSeq = input.seq;
  }

  private separatePlayers(): void {
    const alive = Array.from(this.state.players.values()).filter(
      (pl) => pl.alive && !pl.isGrappling && !pl.isVaulting
    );
    if (alive.length < 2) return;

    const a = alive[0];
    const b = alive[1];
    if (Math.abs(a.y - b.y) > 1.2) return;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    const minDist = PLAYER_RADIUS * 2.05;
    if (dist < minDist && dist > 1e-4) {
      const push = (minDist - dist) * 0.5;
      const nx = dx / dist;
      const nz = dz / dist;

      const ma = this.physics.movePlayer(a.id, -nx * push, 0, -nz * push);
      const mb = this.physics.movePlayer(b.id, nx * push, 0, nz * push);
      a.x = ma.x;
      a.y = ma.y;
      a.z = ma.z;
      b.x = mb.x;
      b.y = mb.y;
      b.z = mb.z;
    }
  }

  // --- Courier Character Kit Abilities ---

  private openWallKickWindow(p: PlayerState, rt: PlayerRuntime, nx: number, nz: number): void {
    const wasReady = p.wallKickWindow > 0;
    p.wallKickWindow = WALL_KICK_WINDOW_S;
    rt.wallKickNormalX = nx;
    rt.wallKickNormalZ = nz;
    if (!wasReady) {
      this.emitVfx({
        type: "wall_kick_ready",
        actorId: p.id,
        x: p.x,
        y: p.y + 0.9,
        z: p.z,
      });
    }
  }

  private activateWallKick(p: PlayerState, rt: PlayerRuntime, aimX: number, aimZ: number): void {
    // Launch toward cursor, biased off the wall if cursor points straight back into it
    let dx = aimX;
    let dz = aimZ;
    const dot = dx * rt.wallKickNormalX + dz * rt.wallKickNormalZ;
    if (dot < 0.15) {
      dx += rt.wallKickNormalX * (0.45 - dot);
      dz += rt.wallKickNormalZ * (0.45 - dot);
    }
    const dir = normalize2D(dx, dz);
    const fx = dir.len > 0 ? dir.x : rt.wallKickNormalX || aimX;
    const fz = dir.len > 0 ? dir.z : rt.wallKickNormalZ || aimZ;

    p.wallKickWindow = 0;
    p.wallKickCd = WALL_KICK_COOLDOWN_S;
    p.dashCd = 0; // Passive resets Vault Dash cooldown!
    p.isVaulting = false;
    rt.vault = null;
    p.isDashing = true;
    p.vy = 2.6;
    rt.grounded = false;
    rt.dash = {
      dirX: fx,
      dirZ: fz,
      speed: WALL_KICK_DISTANCE / WALL_KICK_DURATION_S,
      timer: WALL_KICK_DURATION_S,
      isWallKick: true,
    };

    this.emitVfx({
      type: "wall_kick",
      actorId: p.id,
      x: p.x,
      y: p.y + 0.6,
      z: p.z,
      yaw: Math.atan2(fx, fz),
      text: "WALL KICK!",
    });
  }

  private activateVaultDash(p: PlayerState, rt: PlayerRuntime, aimX: number, aimZ: number): void {
    const dir = normalize2D(aimX, aimZ);
    const fx = dir.len > 0 ? dir.x : 0;
    const fz = dir.len > 0 ? dir.z : 1;

    p.dashCd = DASH_COOLDOWN_S;
    p.isDashing = true;
    rt.dash = {
      dirX: fx,
      dirZ: fz,
      speed: DASH_SPEED,
      timer: DASH_DURATION_S,
      isWallKick: false,
    };

    this.emitVfx({
      type: "dash_start",
      actorId: p.id,
      x: p.x,
      y: p.y + 0.6,
      z: p.z,
      yaw: Math.atan2(fx, fz),
    });
  }

  private startVault(p: PlayerState, rt: PlayerRuntime, obstacleId: string, dirX: number, dirZ: number): void {
    p.isVaulting = true;
    p.speedBuffTimer = VAULT_SPEED_BUFF_DURATION_S;
    rt.grounded = false;
    rt.vault = {
      dirX,
      dirZ,
      speed: 11.2, // cleanly clears a 2.8m crate in 0.32s
      elapsed: 0,
      duration: VAULT_DURATION_S,
      startY: p.y,
      obstacleId,
    };

    this.emitVfx({
      type: "vault",
      actorId: p.id,
      x: p.x,
      y: p.y + 0.9,
      z: p.z,
      yaw: Math.atan2(dirX, dirZ),
      text: "VAULT +30%",
    });
  }

  private activateStrapSwing(p: PlayerState, rt: PlayerRuntime, aimX: number, aimZ: number): void {
    p.meleeCd = MELEE_COOLDOWN_S;
    const nextCombo = p.comboCount + 1;
    const isFinisher = nextCombo >= MELEE_FINISHER_COMBO;

    this.emitVfx({
      type: "melee_swing",
      actorId: p.id,
      x: p.x,
      y: p.y + 0.95,
      z: p.z,
      yaw: p.yaw,
      radius: MELEE_RANGE,
      combo: nextCombo,
      isFinisher,
    });

    const opponent = this.getOpponent(p.id);
    if (!opponent || !opponent.alive) return;

    const toX = opponent.x - p.x;
    const toZ = opponent.z - p.z;
    const dist = Math.hypot(toX, toZ);
    if (dist > MELEE_RANGE + PLAYER_RADIUS) return;

    // Height check prevents hitting someone far below/above
    if (Math.abs(opponent.y - p.y) > 1.8) return;

    let hit = true;
    if (dist > 0.25) {
      const dot = (toX / dist) * aimX + (toZ / dist) * aimZ;
      hit = dot >= MELEE_COS_HALF_ARC;
    }

    if (!hit) return;

    const dmg = isFinisher ? MELEE_FINISHER_DAMAGE : MELEE_DAMAGE;
    p.comboCount = isFinisher ? 0 : nextCombo;
    rt.comboResetTimer = isFinisher ? 0 : MELEE_COMBO_RESET_S;

    this.applyDamage(p.id, opponent.id, dmg, {
      isFinisher,
      text: isFinisher ? `${dmg}!` : `${dmg}`,
    });

    // Every 3rd consecutive hit applies light knockback
    if (isFinisher && opponent.alive) {
      const kbDir = normalize2D(toX, toZ);
      const ort = this.runtimes.get(opponent.id);
      if (ort) {
        opponent.isShoved = true;
        ort.shove = {
          dirX: kbDir.len > 0 ? kbDir.x : aimX,
          dirZ: kbDir.len > 0 ? kbDir.z : aimZ,
          speed: MELEE_FINISHER_KNOCKBACK_DIST / MELEE_FINISHER_KNOCKBACK_DURATION_S,
          timer: MELEE_FINISHER_KNOCKBACK_DURATION_S,
          canWallSlam: false,
          attackerId: p.id,
        };
      }
    }
  }

  private activateParcelSling(p: PlayerState, aimX: number, aimZ: number): void {
    p.parcelCd = PARCEL_COOLDOWN_S;
    const dir = normalize2D(aimX, aimZ);
    const fx = dir.len > 0 ? dir.x : 0;
    const fz = dir.len > 0 ? dir.z : 1;

    const id = `parcel_${++this.projectileSeq}`;
    const spawnX = p.x + fx * (PLAYER_RADIUS + 0.35);
    const spawnY = Math.max(PARCEL_SPAWN_HEIGHT, p.y + PARCEL_SPAWN_HEIGHT);
    const spawnZ = p.z + fz * (PLAYER_RADIUS + 0.35);

    const rt: ProjectileRuntime = {
      id,
      ownerId: p.id,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      dirX: fx,
      dirZ: fz,
      traveled: 0,
    };
    this.projectiles.set(id, rt);

    const stateProj = new ProjectileState();
    stateProj.id = id;
    stateProj.ownerId = p.id;
    stateProj.x = spawnX;
    stateProj.y = spawnY;
    stateProj.z = spawnZ;
    stateProj.dirX = fx;
    stateProj.dirZ = fz;
    this.state.projectiles.set(id, stateProj);

    this.emitVfx({
      type: "parcel_fire",
      actorId: p.id,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      yaw: Math.atan2(fx, fz),
    });
  }

  private updateProjectiles(dt: number): void {
    const toRemove: string[] = [];

    for (const proj of this.projectiles.values()) {
      const step = PARCEL_SPEED * dt;
      const nextX = proj.x + proj.dirX * step;
      const nextZ = proj.z + proj.dirZ * step;
      proj.traveled += step;

      // Tall pillar collision blocks the parcel
      const obsHit = hitTestPointObstacles(nextX, proj.y, nextZ, PARCEL_RADIUS);
      if (obsHit) {
        this.emitVfx({
          type: "hit",
          x: nextX,
          y: proj.y,
          z: nextZ,
        });
        toRemove.push(proj.id);
        continue;
      }

      // Hit check against opposing player
      const target = this.getOpponent(proj.ownerId);
      if (target && target.alive) {
        const dx = target.x - nextX;
        const dz = target.z - nextZ;
        const hitRadius = PLAYER_RADIUS + PARCEL_RADIUS;
        if (dx * dx + dz * dz <= hitRadius * hitRadius && Math.abs(target.y + 0.9 - proj.y) <= 1.25) {
          this.applyDamage(proj.ownerId, target.id, PARCEL_DAMAGE, {
            text: `${PARCEL_DAMAGE}`,
          });

          // Shove enemy backward 3.5m; colliding with a tall pillar triggers 0.6s stun + 10 bonus damage
          const trt = this.runtimes.get(target.id);
          if (trt && target.alive) {
            target.isShoved = true;
            trt.dash = null;
            trt.vault = null;
            target.isDashing = false;
            target.isVaulting = false;
            trt.shove = {
              dirX: proj.dirX,
              dirZ: proj.dirZ,
              speed: PARCEL_SHOVE_DISTANCE / PARCEL_SHOVE_DURATION_S,
              timer: PARCEL_SHOVE_DURATION_S,
              canWallSlam: true,
              attackerId: proj.ownerId,
            };
          }

          toRemove.push(proj.id);
          continue;
        }
      }

      if (proj.traveled >= PARCEL_MAX_RANGE) {
        toRemove.push(proj.id);
        continue;
      }

      proj.x = nextX;
      proj.z = nextZ;
      const stateProj = this.state.projectiles.get(proj.id);
      if (stateProj) {
        stateProj.x = nextX;
        stateProj.y = proj.y;
        stateProj.z = nextZ;
      }
    }

    for (const id of toRemove) {
      this.projectiles.delete(id);
      this.state.projectiles.delete(id);
    }
  }

  private clearProjectiles(): void {
    this.projectiles.clear();
    this.state.projectiles.clear();
  }

  private activateRushHourShortcut(p: PlayerState, rt: PlayerRuntime, aimX: number, aimZ: number): void {
    const target = findGrappleTarget(p.x, p.z, aimX, aimZ);
    if (!target) {
      this.emitVfx({
        type: "grapple_fizzle",
        actorId: p.id,
        x: p.x,
        y: p.y + 1.1,
        z: p.z,
        text: "NO ANCHOR",
      });
      return;
    }

    p.ultCharge = 0;
    p.isGrappling = true;
    p.isDashing = false;
    p.isVaulting = false;
    rt.dash = null;
    rt.vault = null;
    p.grappleX = target.anchorX;
    p.grappleY = target.anchorY;
    p.grappleZ = target.anchorZ;

    const dist = Math.hypot(target.landX - p.x, target.landZ - p.z);
    const duration = clamp(dist / GRAPPLE_PULL_SPEED, 0.16, 0.42);

    rt.grapple = {
      startX: p.x,
      startY: p.y,
      startZ: p.z,
      targetX: target.landX,
      targetY: target.landY,
      targetZ: target.landZ,
      anchorX: target.anchorX,
      anchorY: target.anchorY,
      anchorZ: target.anchorZ,
      elapsed: 0,
      duration,
    };

    this.emitVfx({
      type: "grapple_start",
      actorId: p.id,
      x: p.x,
      y: p.y + 1.1,
      z: p.z,
      x2: target.anchorX,
      y2: target.anchorY,
      z2: target.anchorZ,
      text: "RUSH HOUR!",
    });
  }

  private finishGrappleShockwave(p: PlayerState, rt: PlayerRuntime): void {
    const g = rt.grapple;
    rt.grapple = null;
    p.isGrappling = false;
    p.grappleX = 0;
    p.grappleY = 0;
    p.grappleZ = 0;

    if (g) {
      p.x = g.targetX;
      p.y = g.targetY;
      p.z = g.targetZ;
      this.physics.teleportPlayer(p.id, p.x, p.y, p.z);
    }

    this.emitVfx({
      type: "shockwave",
      actorId: p.id,
      x: p.x,
      y: p.y + 0.08,
      z: p.z,
      radius: GRAPPLE_SHOCKWAVE_RADIUS,
    });

    const opponent = this.getOpponent(p.id);
    if (!opponent || !opponent.alive) return;

    const dx = opponent.x - p.x;
    const dz = opponent.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= GRAPPLE_SHOCKWAVE_RADIUS + PLAYER_RADIUS) {
      this.applyDamage(p.id, opponent.id, GRAPPLE_SHOCKWAVE_DAMAGE, {
        isFinisher: true,
        text: `${GRAPPLE_SHOCKWAVE_DAMAGE}!`,
      });

      const ort = this.runtimes.get(opponent.id);
      if (ort && opponent.alive) {
        const pushDir = normalize2D(dx, dz);
        opponent.vy = GRAPPLE_POPUP_VY;
        ort.grounded = false;
        ort.knockVx = (pushDir.len > 0 ? pushDir.x : 0) * GRAPPLE_OUTWARD_KNOCK_SPEED;
        ort.knockVz = (pushDir.len > 0 ? pushDir.z : 0) * GRAPPLE_OUTWARD_KNOCK_SPEED;
      }
    }
  }

  // --- Damage, Ult Charge & VFX Broadcast ---

  private applyDamage(
    attackerId: string,
    targetId: string,
    amount: number,
    opts?: { isFinisher?: boolean; isBonus?: boolean; text?: string }
  ): void {
    const target = this.state.players.get(targetId);
    const attacker = this.state.players.get(attackerId);
    if (!target || !target.alive) return;

    target.hp = Math.max(0, target.hp - amount);

    // Charge ultimate from dealing and taking damage
    if (attacker) {
      attacker.ultCharge = Math.min(ULT_MAX_CHARGE, attacker.ultCharge + amount * ULT_CHARGE_PER_DMG_DEALT);
    }
    target.ultCharge = Math.min(ULT_MAX_CHARGE, target.ultCharge + amount * ULT_CHARGE_PER_DMG_TAKEN);

    this.emitVfx({
      type: "hit",
      actorId: attackerId,
      targetId,
      x: target.x,
      y: target.y + 1.5,
      z: target.z,
      damage: amount,
      isFinisher: opts?.isFinisher,
      isBonus: opts?.isBonus,
      text: opts?.text ?? `${amount}`,
    });

    if (target.hp <= 0) {
      target.alive = false;
      this.emitVfx({
        type: "ko",
        actorId: attackerId,
        targetId,
        x: target.x,
        y: target.y + 1.0,
        z: target.z,
        text: "K.O.!",
      });
      this.endRound(attackerId, "ko");
    }
  }

  private getOpponent(id: string): PlayerState | undefined {
    for (const p of this.state.players.values()) {
      if (p.id !== id) return p;
    }
    return undefined;
  }

  private emitVfx(event: VfxEventMessage): void {
    this.broadcast(MSG_VFX, event);
  }
}
