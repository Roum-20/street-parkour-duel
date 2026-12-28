import * as THREE from "three";
import { getStateCallbacks, type Room } from "colyseus.js";
import {
  FIXED_DT,
  PLAYER_BASE_SPEED,
  PLAYER_RADIUS,
  ULT_MAX_CHARGE,
  VAULT_SPEED_BUFF_MULT,
  findGrappleTarget,
  lerp,
  lerpAngle,
  normalize2D,
  resolveCircleObstacles,
  type DuelRoomState,
  type PlayerState,
} from "@spd/shared";
import { NetworkClient } from "../net/NetworkClient";
import { Hud } from "../ui/Hud";
import { ArenaScene, type CourierRig } from "./ArenaScene";
import { EffectsManager } from "./EffectsManager";

interface PendingInput {
  seq: number;
  moveX: number;
  moveZ: number;
  speedMult: number;
  dt: number;
}

interface RemoteSnapshot {
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface RemoteVisual {
  rig: CourierRig;
  snapshots: RemoteSnapshot[];
  lastX: number;
  lastY: number;
  lastZ: number;
}

// 45-degree isometric camera offset (elevation = atan2(20.5, hypot(14.5, 14.5)) = 45.0°)
const ISO_OFFSET = new THREE.Vector3(14.5, 20.5, 14.5);
// Camera-basis XZ vectors so WASD always matches the screen orientation
const SCREEN_UP_X = -Math.SQRT1_2;
const SCREEN_UP_Z = -Math.SQRT1_2;
const SCREEN_RIGHT_X = Math.SQRT1_2;
const SCREEN_RIGHT_Z = -Math.SQRT1_2;

export class GameClient {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly arena: ArenaScene;
  private readonly effects: EffectsManager;
  private readonly network: NetworkClient;
  private readonly hud: Hud;

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly mouseNdc = new THREE.Vector2(0, 0);
  private readonly aimPoint = new THREE.Vector3(0, 0, 0);

  private readonly keys = new Set<string>();
  private pointerDown = false;
  private edgeAttack = false;
  private edgeDash = false;
  private edgeParcel = false;
  private edgeUlt = false;

  private inputSeq = 0;
  private inputAccum = 0;
  private pendingInputs: PendingInput[] = [];

  private localRig: CourierRig | null = null;
  private localPred = { x: 0, y: 0, z: 0, yaw: 0, initialized: false };
  private remotes = new Map<string, RemoteVisual>();
  private projectileMeshes = new Map<string, THREE.Group>();

  private camTarget = new THREE.Vector3(0, 0.9, 0);
  private shakeIntensity = 0;
  private lastFrameTime = performance.now();
  private animTime = 0;

  private room: Room<DuelRoomState> | null = null;
  private rafId = 0;

  constructor() {
    const canvas = document.getElementById("game-canvas") as HTMLCanvasElement;
    const floatingLayer = document.getElementById("floating-layer") as HTMLElement;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.5, 160);
    this.camera.position.copy(ISO_OFFSET);
    this.camera.lookAt(this.camTarget);

    this.arena = new ArenaScene();
    this.effects = new EffectsManager(this.arena.scene, floatingLayer);
    this.effects.onCameraShake = (amount) => {
      this.shakeIntensity = Math.min(0.85, Math.max(this.shakeIntensity, amount));
    };

    this.network = new NetworkClient();
    this.network.onVfx = (evt) => this.effects.handleEvent(evt);
    this.network.onDisconnect = () => {
      this.cleanupRoomVisuals();
      this.hud.showJoinScreen();
    };

    this.hud = new Hud(this.network.serverUrl);
    this.bindUiEvents();
    this.bindInputEvents(canvas);

    this.hud.showJoinScreen();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private bindUiEvents(): void {
    const join = async () => {
      this.hud.setConnecting();
      try {
        const name = this.hud.nameInput.value.trim() || "Courier";
        const room = await this.network.joinDuel(name);
        this.attachRoom(room);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not connect to server.";
        this.hud.showJoinError(`Connection failed: ${msg}`);
      }
    };

    this.hud.joinBtn.addEventListener("click", () => void join());
    this.hud.nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") void join();
    });

    this.hud.rematchBtn.addEventListener("click", () => {
      if (this.room && this.room.state.players.size < 2) {
        void this.network.leave().then(() => this.hud.showJoinScreen());
        return;
      }
      this.network.sendRematch();
    });

    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  private bindInputEvents(canvas: HTMLCanvasElement): void {
    window.addEventListener("keydown", (e) => {
      if (document.activeElement === this.hud.nameInput) return;
      const code = e.code;

      if (code === "Space" || code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight") {
        e.preventDefault();
      }

      const isFresh = !e.repeat;
      this.keys.add(code);

      if (isFresh) {
        if (code === "Space" || code === "ShiftLeft" || code === "ShiftRight") {
          this.edgeDash = true;
        } else if (code === "KeyE") {
          this.edgeParcel = true;
        } else if (code === "KeyR") {
          this.edgeUlt = true;
        } else if (code === "Enter" && this.room?.state.phase === "match_over") {
          this.network.sendRematch();
        }
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.keys.clear();
      this.pointerDown = false;
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    });

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 0) {
        this.pointerDown = true;
        this.edgeAttack = true;
      }
    });

    window.addEventListener("pointerup", (e) => {
      if (e.button === 0) {
        this.pointerDown = false;
      }
    });
  }

  private attachRoom(room: Room<DuelRoomState>): void {
    this.cleanupRoomVisuals();
    this.room = room;
    const $ = getStateCallbacks(room);

    $(room.state).players.onAdd((player, sessionId) => {
      if (sessionId === room.sessionId) {
        this.localRig = this.arena.createCourierRig(player.slot);
        this.localPred = {
          x: player.x,
          y: player.y,
          z: player.z,
          yaw: player.yaw,
          initialized: true,
        };
      } else {
        const rig = this.arena.createCourierRig(player.slot);
        this.remotes.set(sessionId, {
          rig,
          snapshots: [{ time: performance.now(), x: player.x, y: player.y, z: player.z, yaw: player.yaw }],
          lastX: player.x,
          lastY: player.y,
          lastZ: player.z,
        });
      }
    });

    $(room.state).players.onRemove((_player, sessionId) => {
      if (sessionId === room.sessionId && this.localRig) {
        this.arena.removeCourierRig(this.localRig);
        this.localRig = null;
        this.localPred.initialized = false;
      }
      const remote = this.remotes.get(sessionId);
      if (remote) {
        this.arena.removeCourierRig(remote.rig);
        this.remotes.delete(sessionId);
      }
    });

    $(room.state).projectiles.onAdd((proj, projId) => {
      const mesh = this.arena.createParcelMesh();
      mesh.position.set(proj.x, proj.y, proj.z);
      this.projectileMeshes.set(projId, mesh);
    });

    $(room.state).projectiles.onRemove((_proj, projId) => {
      const mesh = this.projectileMeshes.get(projId);
      if (mesh) {
        this.arena.scene.remove(mesh);
        this.projectileMeshes.delete(projId);
      }
    });

    room.onStateChange((state) => {
      this.reconcileLocalPlayer(state);
      this.recordRemoteSnapshots(state);
      this.hud.update(state, room.sessionId, room.roomId);
    });
  }

  private cleanupRoomVisuals(): void {
    if (this.localRig) {
      this.arena.removeCourierRig(this.localRig);
      this.localRig = null;
    }
    this.localPred.initialized = false;
    this.pendingInputs = [];

    for (const r of this.remotes.values()) {
      this.arena.removeCourierRig(r.rig);
    }
    this.remotes.clear();

    for (const mesh of this.projectileMeshes.values()) {
      this.arena.scene.remove(mesh);
    }
    this.projectileMeshes.clear();

    this.arena.updateGrapplePreview(false);
    this.room = null;
  }

  /**
   * Reconciles client-side prediction against authoritative server position.
   */
  private reconcileLocalPlayer(state: DuelRoomState): void {
    const server = state.players.get(this.network.sessionId);
    if (!server) return;

    // Discard acknowledged inputs
    this.pendingInputs = this.pendingInputs.filter((inp) => inp.seq > server.lastProcessedSeq);

    const authoritativeMotion =
      server.isDashing ||
      server.isVaulting ||
      server.isGrappling ||
      server.isShoved ||
      server.stunTimer > 0 ||
      state.phase !== "playing" ||
      server.y < -0.15 ||
      server.y > 0.15;

    if (!this.localPred.initialized || authoritativeMotion) {
      this.localPred.x = lerp(this.localPred.x, server.x, authoritativeMotion ? 0.65 : 1);
      this.localPred.y = lerp(this.localPred.y, server.y, authoritativeMotion ? 0.65 : 1);
      this.localPred.z = lerp(this.localPred.z, server.z, authoritativeMotion ? 0.65 : 1);
      this.localPred.initialized = true;
      return;
    }

    // Re-simulate unacknowledged grounded WASD steps on top of server state
    let rx = server.x;
    let rz = server.z;
    for (const inp of this.pendingInputs) {
      rx += inp.moveX * PLAYER_BASE_SPEED * inp.speedMult * inp.dt;
      rz += inp.moveZ * PLAYER_BASE_SPEED * inp.speedMult * inp.dt;
      const res = resolveCircleObstacles(rx, rz, PLAYER_RADIUS);
      rx = res.x;
      rz = res.z;
    }

    const err = Math.hypot(rx - this.localPred.x, rz - this.localPred.z);
    if (err > 2.2) {
      // Snap on teleport / round reset
      this.localPred.x = server.x;
      this.localPred.y = server.y;
      this.localPred.z = server.z;
      this.pendingInputs = [];
    } else if (err > 0.04) {
      // Gentle correction keeps local controls responsive with zero rubber-banding
      this.localPred.x = lerp(this.localPred.x, rx, 0.25);
      this.localPred.z = lerp(this.localPred.z, rz, 0.25);
    }

    this.localPred.y = lerp(this.localPred.y, server.y, 0.55);
  }

  private recordRemoteSnapshots(state: DuelRoomState): void {
    const now = performance.now();
    for (const [id, remote] of this.remotes.entries()) {
      const p = state.players.get(id);
      if (!p) continue;

      const distJump = Math.hypot(p.x - remote.lastX, p.z - remote.lastZ);
      if (distJump > 6.0) {
        // Snap immediately on round reset
        remote.snapshots = [];
      }

      remote.lastX = p.x;
      remote.lastY = p.y;
      remote.lastZ = p.z;
      remote.snapshots.push({ time: now, x: p.x, y: p.y, z: p.z, yaw: p.yaw });
      if (remote.snapshots.length > 24) {
        remote.snapshots.shift();
      }
    }
  }

  private computeScreenRelativeMove(): { x: number; z: number } {
    let rawRight = 0;
    let rawUp = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) rawUp += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) rawUp -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) rawRight += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) rawRight -= 1;

    const wx = rawUp * SCREEN_UP_X + rawRight * SCREEN_RIGHT_X;
    const wz = rawUp * SCREEN_UP_Z + rawRight * SCREEN_RIGHT_Z;
    const norm = normalize2D(wx, wz);
    return { x: norm.x, z: norm.z };
  }

  private updateAimRaycast(): void {
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.aimPoint);
    if (hit) {
      this.arena.aimReticle.position.set(this.aimPoint.x, 0, this.aimPoint.z);
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.animTime += dt;

    this.arena.updateAmbient(dt);
    this.updateAimRaycast();

    const state = this.room?.state;
    const localState = state?.players.get(this.network.sessionId);

    // Fixed 30Hz input send + local prediction step
    if (this.room && localState && (state?.phase === "playing" || state?.phase === "countdown")) {
      const toAimX = this.aimPoint.x - this.localPred.x;
      const toAimZ = this.aimPoint.z - this.localPred.z;
      if (Math.hypot(toAimX, toAimZ) > 0.08) {
        this.localPred.yaw = Math.atan2(toAimX, toAimZ);
      }

      this.inputAccum += dt;
      while (this.inputAccum >= FIXED_DT) {
        this.inputAccum -= FIXED_DT;
        this.sendPredictedTick(localState, state.phase === "playing");
      }
    }

    // Update Local Courier Mesh & Animations
    if (this.localRig && localState) {
      this.updateCourierVisual(
        this.localRig,
        localState,
        this.localPred.x,
        this.localPred.y,
        this.localPred.z,
        this.localPred.yaw
      );
    }

    // Live Grapple Target Telegraph when Ultimate is Ready
    if (
      state?.phase === "playing" &&
      localState &&
      localState.alive &&
      localState.ultCharge >= ULT_MAX_CHARGE
    ) {
      const aimX = Math.sin(this.localPred.yaw);
      const aimZ = Math.cos(this.localPred.yaw);
      const target = findGrappleTarget(this.localPred.x, this.localPred.z, aimX, aimZ);
      if (target) {
        this.arena.updateGrapplePreview(
          true,
          this.localPred.x,
          this.localPred.y,
          this.localPred.z,
          target.anchorX,
          target.anchorY,
          target.anchorZ
        );
      } else {
        this.arena.updateGrapplePreview(false);
      }
    } else {
      this.arena.updateGrapplePreview(false);
    }

    // Interpolate Remote Opponent Smoothly (90ms render delay)
    const renderTime = now - 90;
    for (const [id, remote] of this.remotes.entries()) {
      const rState = state?.players.get(id);
      if (!rState) continue;

      const interp = this.sampleRemoteSnapshot(remote.snapshots, renderTime, rState);
      this.updateCourierVisual(remote.rig, rState, interp.x, interp.y, interp.z, interp.yaw);
    }

    // Update Parcel Sling Projectiles
    if (state) {
      for (const [projId, mesh] of this.projectileMeshes.entries()) {
        const proj = state.projectiles.get(projId);
        if (!proj) continue;
        mesh.position.set(
          lerp(mesh.position.x, proj.x, 0.55),
          proj.y,
          lerp(mesh.position.z, proj.z, 0.55)
        );
        mesh.rotation.x += dt * 12;
        mesh.rotation.y += dt * 10;
      }
    }

    // Smooth Isometric 45° Camera Follow with Subtle Aim Look-ahead + Shake
    const desiredFocusX = this.localPred.initialized
      ? this.localPred.x + Math.sin(this.localPred.yaw) * 0.9
      : 0;
    const desiredFocusZ = this.localPred.initialized
      ? this.localPred.z + Math.cos(this.localPred.yaw) * 0.9
      : 0;

    this.camTarget.x = lerp(this.camTarget.x, desiredFocusX, Math.min(1, dt * 6.5));
    this.camTarget.z = lerp(this.camTarget.z, desiredFocusZ, Math.min(1, dt * 6.5));
    this.camTarget.y = 0.85;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.005) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.max(0, 1 - dt * 10);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.position.set(
      this.camTarget.x + ISO_OFFSET.x + shakeX,
      this.camTarget.y + ISO_OFFSET.y + shakeY,
      this.camTarget.z + ISO_OFFSET.z
    );
    this.camera.lookAt(this.camTarget);

    this.effects.update(dt, this.camera);
    this.renderer.render(this.arena.scene, this.camera);
  };

  private sendPredictedTick(localState: PlayerState, isPlaying: boolean): void {
    const move = isPlaying ? this.computeScreenRelativeMove() : { x: 0, z: 0 };
    const attack = isPlaying && (this.edgeAttack || this.pointerDown);
    const dash = isPlaying && this.edgeDash;
    const parcel = isPlaying && this.edgeParcel;
    const ult = isPlaying && this.edgeUlt;

    this.edgeAttack = false;
    this.edgeDash = false;
    this.edgeParcel = false;
    this.edgeUlt = false;

    const seq = ++this.inputSeq;
    this.network.sendInput({
      seq,
      moveX: move.x,
      moveZ: move.z,
      aimYaw: this.localPred.yaw,
      aimX: this.aimPoint.x,
      aimZ: this.aimPoint.z,
      attack,
      dash,
      parcel,
      ult,
    });

    const canPredict =
      isPlaying &&
      localState.alive &&
      !localState.isDashing &&
      !localState.isVaulting &&
      !localState.isGrappling &&
      !localState.isShoved &&
      localState.stunTimer <= 0 &&
      Math.abs(localState.y) < 0.2;

    if (canPredict) {
      const speedMult = localState.speedBuffTimer > 0 ? VAULT_SPEED_BUFF_MULT : 1.0;
      const nextX = this.localPred.x + move.x * PLAYER_BASE_SPEED * speedMult * FIXED_DT;
      const nextZ = this.localPred.z + move.z * PLAYER_BASE_SPEED * speedMult * FIXED_DT;
      const resolved = resolveCircleObstacles(nextX, nextZ, PLAYER_RADIUS);
      this.localPred.x = resolved.x;
      this.localPred.z = resolved.z;

      this.pendingInputs.push({
        seq,
        moveX: move.x,
        moveZ: move.z,
        speedMult,
        dt: FIXED_DT,
      });
    }
  }

  private sampleRemoteSnapshot(
    snapshots: RemoteSnapshot[],
    renderTime: number,
    fallback: PlayerState
  ): { x: number; y: number; z: number; yaw: number } {
    if (snapshots.length === 0) {
      return { x: fallback.x, y: fallback.y, z: fallback.z, yaw: fallback.yaw };
    }
    if (snapshots.length === 1 || renderTime <= snapshots[0].time) {
      const s = snapshots[0];
      return { x: s.x, y: s.y, z: s.z, yaw: s.yaw };
    }
    for (let i = 0; i < snapshots.length - 1; i++) {
      const a = snapshots[i];
      const b = snapshots[i + 1];
      if (renderTime >= a.time && renderTime <= b.time) {
        const span = Math.max(1, b.time - a.time);
        const t = (renderTime - a.time) / span;
        return {
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t),
          z: lerp(a.z, b.z, t),
          yaw: lerpAngle(a.yaw, b.yaw, t),
        };
      }
    }
    const last = snapshots[snapshots.length - 1];
    return { x: last.x, y: last.y, z: last.z, yaw: last.yaw };
  }

  private updateCourierVisual(
    rig: CourierRig,
    state: PlayerState,
    x: number,
    y: number,
    z: number,
    yaw: number
  ): void {
    rig.root.position.set(x, y, z);
    rig.root.rotation.y = yaw;

    // Movement bob & parkour forward lean
    const speed = Math.hypot(state.vx, state.vz);
    const moving = speed > 0.6 && Math.abs(y) < 0.25;
    if (state.isDashing || state.isGrappling) {
      rig.bodyGroup.rotation.x = 0.42;
      rig.bodyGroup.position.y = 0;
    } else if (state.isVaulting) {
      rig.bodyGroup.rotation.x = 0.55;
      rig.bodyGroup.position.y = Math.sin(this.animTime * 22) * 0.08;
    } else if (state.isShoved) {
      rig.bodyGroup.rotation.x = -0.35;
    } else if (moving) {
      rig.bodyGroup.rotation.x = 0.14;
      rig.bodyGroup.position.y = Math.abs(Math.sin(this.animTime * 13)) * 0.09;
    } else {
      rig.bodyGroup.rotation.x = lerp(rig.bodyGroup.rotation.x, 0, 0.25);
      rig.bodyGroup.position.y = lerp(rig.bodyGroup.position.y, 0, 0.25);
    }

    // Strap whip feedback when melee is on cooldown
    if (state.meleeCd > 0.18) {
      rig.strapTail.rotation.y = Math.sin(this.animTime * 48) * 1.1;
      rig.strapTail.scale.set(1.2, 1.2, 1.65);
    } else {
      rig.strapTail.rotation.y = Math.sin(this.animTime * 7) * 0.22;
      rig.strapTail.scale.set(1, 1, 1);
    }

    // Passive telegraph: Wall-Kick Reflex pulsing gold hexagon
    const kickReady = state.wallKickWindow > 0 && state.wallKickCd <= 0;
    rig.wallKickRing.visible = kickReady;
    if (kickReady) {
      const pulse = 1.0 + Math.sin(this.animTime * 22) * 0.14;
      rig.wallKickRing.scale.setScalar(pulse);
      rig.wallKickRing.rotation.z += 0.08;
    }

    // Vault +30% speed boost ring
    rig.speedRing.visible = state.speedBuffTimer > 0;
    if (rig.speedRing.visible) {
      rig.speedRing.rotation.z -= 0.06;
    }

    // Wall-slam stun halo
    rig.stunHalo.visible = state.stunTimer > 0;
    if (rig.stunHalo.visible) {
      rig.stunHalo.rotation.y += 0.12;
    }

    // Active Rush-Hour Grapple tether rope
    rig.grappleLine.visible = state.isGrappling;
    if (state.isGrappling) {
      const pos = rig.grappleGeo.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, x, y + 1.05, z);
      pos.setXYZ(1, state.grappleX, state.grappleY, state.grappleZ);
      pos.needsUpdate = true;
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanupRoomVisuals();
    this.renderer.dispose();
  }
}
