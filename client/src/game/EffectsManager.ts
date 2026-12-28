import * as THREE from "three";
import { MELEE_ARC_DEG, MELEE_RANGE, type VfxEventMessage } from "@spd/shared";

interface TimedMesh {
  mesh: THREE.Object3D;
  age: number;
  life: number;
  update: (t: number, dt: number) => void;
}

interface FloatingLabel {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  life: number;
  riseSpeed: number;
}

/**
 * Renders crisp ability telegraphs, impact rings, sparks, shockwaves,
 * and world-space floating combat text.
 */
export class EffectsManager {
  private readonly scene: THREE.Scene;
  private readonly floatingLayer: HTMLElement;
  private activeMeshes: TimedMesh[] = [];
  private floatingLabels: FloatingLabel[] = [];
  private readonly tmpVec = new THREE.Vector3();

  public onCameraShake?: (intensity: number) => void;

  constructor(scene: THREE.Scene, floatingLayer: HTMLElement) {
    this.scene = scene;
    this.floatingLayer = floatingLayer;
  }

  public handleEvent(evt: VfxEventMessage): void {
    switch (evt.type) {
      case "melee_swing":
        this.spawnMeleeArc(
          evt.x,
          evt.y,
          evt.z,
          evt.yaw ?? 0,
          evt.radius ?? MELEE_RANGE,
          Boolean(evt.isFinisher)
        );
        break;
      case "dash_start":
        this.spawnExpandingRing(evt.x, 0.12, evt.z, 0.35, 1.35, 0x2cf2ff, 0.24);
        break;
      case "vault":
        this.spawnExpandingRing(evt.x, evt.y - 0.5, evt.z, 0.4, 1.8, 0x2cf2ff, 0.3);
        this.spawnBurstSparks(evt.x, evt.y - 0.2, evt.z, 0x2cf2ff, 8, 4.0);
        if (evt.text) this.spawnFloatingText(evt.x, evt.y + 1.0, evt.z, evt.text, "bonus");
        break;
      case "wall_kick_ready":
        this.spawnExpandingRing(evt.x, evt.y, evt.z, 0.3, 1.4, 0xffd447, 0.28);
        break;
      case "wall_kick":
        this.spawnExpandingRing(evt.x, evt.y, evt.z, 0.35, 2.0, 0xffd447, 0.32);
        this.spawnBurstSparks(evt.x, evt.y, evt.z, 0xffd447, 10, 5.5);
        this.onCameraShake?.(0.18);
        if (evt.text) this.spawnFloatingText(evt.x, evt.y + 1.2, evt.z, evt.text, "finisher");
        break;
      case "parcel_fire":
        this.spawnExpandingRing(evt.x, evt.y, evt.z, 0.2, 0.9, 0xff9f33, 0.18);
        break;
      case "hit":
        this.spawnBurstSparks(
          evt.x,
          evt.y - 0.3,
          evt.z,
          evt.isFinisher ? 0xffd447 : evt.isBonus ? 0x2cf2ff : 0xffffff,
          evt.isFinisher ? 12 : 7,
          5.2
        );
        if (evt.damage) {
          this.onCameraShake?.(evt.isFinisher ? 0.32 : evt.isBonus ? 0.28 : 0.14);
        }
        if (evt.text) {
          this.spawnFloatingText(
            evt.x,
            evt.y + 0.35,
            evt.z,
            evt.text,
            evt.isFinisher ? "finisher" : evt.isBonus ? "bonus" : "normal"
          );
        }
        break;
      case "wall_slam":
        this.spawnExpandingRing(evt.x, evt.y, evt.z, 0.35, 2.6, 0x2cf2ff, 0.38);
        this.spawnBurstSparks(evt.x, evt.y, evt.z, 0x2cf2ff, 16, 7.5);
        this.onCameraShake?.(0.45);
        if (evt.text) {
          this.spawnFloatingText(evt.x, evt.y + 0.85, evt.z, evt.text, "bonus");
        }
        break;
      case "grapple_start":
        this.spawnExpandingRing(evt.x, 0.2, evt.z, 0.35, 1.9, 0xffd447, 0.3);
        if (evt.x2 !== undefined && evt.y2 !== undefined && evt.z2 !== undefined) {
          this.spawnExpandingRing(evt.x2, evt.y2, evt.z2, 0.2, 1.1, 0x2cf2ff, 0.26);
        }
        if (evt.text) this.spawnFloatingText(evt.x, evt.y + 1.1, evt.z, evt.text, "finisher");
        break;
      case "grapple_fizzle":
        if (evt.text) this.spawnFloatingText(evt.x, evt.y + 0.9, evt.z, evt.text, "normal");
        break;
      case "shockwave":
        this.spawnShockwave(evt.x, evt.y, evt.z, evt.radius ?? 3.0);
        this.onCameraShake?.(0.55);
        break;
      case "ring_out":
        this.spawnBurstSparks(evt.x, Math.max(-0.5, evt.y), evt.z, 0xff4767, 20, 8.0);
        this.onCameraShake?.(0.5);
        this.spawnFloatingText(evt.x, 1.2, evt.z, "RING OUT!", "danger");
        break;
      case "ko":
        this.spawnShockwave(evt.x, 0.2, evt.z, 3.4);
        this.onCameraShake?.(0.6);
        this.spawnFloatingText(evt.x, evt.y + 1.2, evt.z, "K.O.!", "danger");
        break;
    }
  }

  private spawnMeleeArc(
    x: number,
    y: number,
    z: number,
    yaw: number,
    radius: number,
    isFinisher: boolean
  ): void {
    const arcRad = (MELEE_ARC_DEG * Math.PI) / 180;
    const geo = new THREE.RingGeometry(0.45, radius, 22, 1, -arcRad * 0.5, arcRad);
    const mat = new THREE.MeshBasicMaterial({
      color: isFinisher ? 0xffd447 : 0xeaf6ff,
      transparent: true,
      opacity: isFinisher ? 0.88 : 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    // Align sector center with +Z rotated by yaw
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = yaw - Math.PI * 0.5;
    this.scene.add(mesh);

    this.activeMeshes.push({
      mesh,
      age: 0,
      life: isFinisher ? 0.24 : 0.16,
      update: (t) => {
        const s = 0.82 + t * 0.26;
        mesh.scale.set(s, s, s);
        mat.opacity = (isFinisher ? 0.88 : 0.65) * (1 - t);
      },
    });
  }

  private spawnExpandingRing(
    x: number,
    y: number,
    z: number,
    startR: number,
    endR: number,
    color: number,
    life: number
  ): void {
    const geo = new THREE.RingGeometry(0.76, 1.0, 28);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startR);
    this.scene.add(mesh);

    this.activeMeshes.push({
      mesh,
      age: 0,
      life,
      update: (t) => {
        const r = startR + (endR - startR) * (1 - Math.pow(1 - t, 2));
        mesh.scale.setScalar(r);
        mat.opacity = 0.9 * (1 - t);
      },
    });
  }

  private spawnShockwave(x: number, y: number, z: number, radius: number): void {
    this.spawnExpandingRing(x, y + 0.08, z, 0.4, radius, 0xffd447, 0.42);
    this.spawnExpandingRing(x, y + 0.14, z, 0.2, radius * 0.82, 0x2cf2ff, 0.34);

    // Translucent impact dome flash
    const domeGeo = new THREE.SphereGeometry(radius * 0.55, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0xffd447,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.set(x, y, z);
    this.scene.add(dome);

    this.activeMeshes.push({
      mesh: dome,
      age: 0,
      life: 0.35,
      update: (t) => {
        const s = 0.5 + t * 1.15;
        dome.scale.set(s, s * 0.55, s);
        domeMat.opacity = 0.38 * (1 - t);
      },
    });

    this.spawnBurstSparks(x, y + 0.35, z, 0xffd447, 18, 7.5);
  }

  private spawnBurstSparks(
    x: number,
    y: number,
    z: number,
    color: number,
    count: number,
    speed: number
  ): void {
    const geo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
      });
      const spark = new THREE.Mesh(geo, mat);
      spark.position.set(x, y, z);
      this.scene.add(spark);

      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = speed * (0.55 + Math.random() * 0.65);
      const vx = Math.cos(angle) * spd;
      const vz = Math.sin(angle) * spd;
      let vy = 2.0 + Math.random() * 4.2;

      this.activeMeshes.push({
        mesh: spark,
        age: 0,
        life: 0.32 + Math.random() * 0.16,
        update: (t, dt) => {
          vy -= 14 * dt;
          spark.position.x += vx * dt;
          spark.position.y += vy * dt;
          spark.position.z += vz * dt;
          spark.rotation.x += 8 * dt;
          spark.rotation.y += 6 * dt;
          spark.scale.setScalar(1 - t * 0.7);
          mat.opacity = 1 - t;
        },
      });
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    z: number,
    text: string,
    variant: "normal" | "finisher" | "bonus" | "danger"
  ): void {
    const el = document.createElement("div");
    el.className = variant === "normal" ? "float-text" : `float-text ${variant}`;
    el.textContent = text;
    this.floatingLayer.appendChild(el);

    this.floatingLabels.push({
      el,
      worldPos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.35, y, z),
      age: 0,
      life: 0.9,
      riseSpeed: 1.5,
    });
  }

  public update(dt: number, camera: THREE.Camera): void {
    for (let i = this.activeMeshes.length - 1; i >= 0; i--) {
      const fx = this.activeMeshes[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.life);
      fx.update(t, dt);

      if (fx.age >= fx.life) {
        this.scene.remove(fx.mesh);
        if (fx.mesh instanceof THREE.Mesh) {
          if (fx.mesh.geometry) fx.mesh.geometry.dispose();
          const m = fx.mesh.material;
          if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
          else m.dispose();
        }
        this.activeMeshes.splice(i, 1);
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = this.floatingLabels.length - 1; i >= 0; i--) {
      const lbl = this.floatingLabels[i];
      lbl.age += dt;
      const t = Math.min(1, lbl.age / lbl.life);
      lbl.worldPos.y += lbl.riseSpeed * dt;

      this.tmpVec.copy(lbl.worldPos).project(camera);
      const sx = (this.tmpVec.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpVec.y * 0.5 + 0.5) * h;

      lbl.el.style.left = `${sx}px`;
      lbl.el.style.top = `${sy}px`;
      lbl.el.style.opacity = `${1 - Math.pow(t, 2)}`;

      if (lbl.age >= lbl.life) {
        lbl.el.remove();
        this.floatingLabels.splice(i, 1);
      }
    }
  }
}
