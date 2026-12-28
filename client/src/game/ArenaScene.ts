import * as THREE from "three";
import {
  ARENA_FLOOR_THICKNESS,
  ARENA_HALF,
  ARENA_OBSTACLES,
  ARENA_SIZE,
  PLAYER_RADIUS,
  type ObstacleDef,
} from "@spd/shared";

export interface CourierRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  strapTail: THREE.Mesh;
  wallKickRing: THREE.Mesh;
  speedRing: THREE.Mesh;
  stunHalo: THREE.Group;
  grappleLine: THREE.Line;
  grappleGeo: THREE.BufferGeometry;
  baseColor: number;
}

function createConcreteTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Warm slate rooftop concrete
  ctx.fillStyle = "#3a424d";
  ctx.fillRect(0, 0, size, size);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 50 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 10}, 0.25)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Concrete expansion slab grid
  ctx.strokeStyle = "rgba(22, 27, 34, 0.55)";
  ctx.lineWidth = 3;
  const step = size / 4;
  for (let i = 0; i <= 4; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle weathered highlights along slab edges
  ctx.strokeStyle = "rgba(180, 198, 220, 0.08)";
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const p = i * step + 3;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHazardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#1c2128";
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = "#f2b824";
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x + 48, 64);
    ctx.lineTo(x + 24, 64);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(8, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the 24m x 24m dusk urban rooftop arena, skyline silhouette,
 * 5 obstacles (3 low vaultable, 2 tall pillars), and stylized courier rigs.
 */
export class ArenaScene {
  public readonly scene = new THREE.Scene();
  public readonly acFans: THREE.Object3D[] = [];
  public readonly aimReticle: THREE.Group;
  public readonly grappleReticle: THREE.Group;
  public readonly grapplePreviewLine: THREE.Line;
  private readonly grapplePreviewGeo: THREE.BufferGeometry;

  constructor() {
    this.scene.background = new THREE.Color("#1f2c3f");
    this.scene.fog = new THREE.FogExp2("#1f2c3f", 0.0145);

    this.setupLighting();
    this.buildArenaFloor();
    this.buildDistantSkyline();
    this.buildObstacles();

    this.aimReticle = this.buildAimReticle();
    this.scene.add(this.aimReticle);

    this.grappleReticle = this.buildGrappleReticle();
    this.grappleReticle.visible = false;
    this.scene.add(this.grappleReticle);

    this.grapplePreviewGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.grapplePreviewLine = new THREE.Line(
      this.grapplePreviewGeo,
      new THREE.LineDashedMaterial({
        color: 0x2cf2ff,
        dashSize: 0.45,
        gapSize: 0.3,
        transparent: true,
        opacity: 0.72,
      })
    );
    this.grapplePreviewLine.visible = false;
    this.scene.add(this.grapplePreviewLine);
  }

  private setupLighting(): void {
    // Cool dusk sky vs warm street bounce
    const hemi = new THREE.HemisphereLight(0x9ac4ff, 0x3b2c25, 0.95);
    this.scene.add(hemi);

    // Golden-hour directional key light
    const sun = new THREE.DirectionalLight(0xffdfb0, 1.85);
    sun.position.set(16, 28, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 70;
    const d = 17;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Cool cyan rim light from opposite corner for figure-ground pop
    const rim = new THREE.DirectionalLight(0x3ad1ff, 0.55);
    rim.position.set(-18, 10, -14);
    this.scene.add(rim);
  }

  private buildArenaFloor(): void {
    const concreteTex = createConcreteTexture();
    const deckGeo = new THREE.BoxGeometry(ARENA_SIZE, ARENA_FLOOR_THICKNESS, ARENA_SIZE);
    const deckMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.88,
      metalness: 0.08,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(0, -ARENA_FLOOR_THICKNESS * 0.5, 0);
    deck.receiveShadow = true;
    this.scene.add(deck);

    // Deep building shaft underneath the rooftop so ring-out edges read dramatically
    const shaftGeo = new THREE.BoxGeometry(ARENA_SIZE - 0.6, 28, ARENA_SIZE - 0.6);
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x1e2530,
      roughness: 0.92,
      metalness: 0.1,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.set(0, -ARENA_FLOOR_THICKNESS - 14, 0);
    this.scene.add(shaft);

    // Hazard stripe border around all 4 drop-off edges
    const hazardTex = createHazardTexture();
    const stripMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.65,
      emissive: 0x453000,
      emissiveIntensity: 0.25,
    });
    const stripW = 0.55;
    const hGeo = new THREE.PlaneGeometry(ARENA_SIZE, stripW);
    const vGeo = new THREE.PlaneGeometry(stripW, ARENA_SIZE - stripW * 2);

    const north = new THREE.Mesh(hGeo, stripMat);
    north.rotation.x = -Math.PI / 2;
    north.position.set(0, 0.012, -ARENA_HALF + stripW * 0.5);
    north.receiveShadow = true;
    this.scene.add(north);

    const south = north.clone();
    south.position.z = ARENA_HALF - stripW * 0.5;
    this.scene.add(south);

    const west = new THREE.Mesh(vGeo, stripMat);
    west.rotation.x = -Math.PI / 2;
    west.position.set(-ARENA_HALF + stripW * 0.5, 0.012, 0);
    west.receiveShadow = true;
    this.scene.add(west);

    const east = west.clone();
    east.position.x = ARENA_HALF - stripW * 0.5;
    this.scene.add(east);

    // Glowing drop-off edge warning trim (thin red-orange rails at deck rim)
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xff8d2b, transparent: true, opacity: 0.85 });
    const rimX = new THREE.BoxGeometry(ARENA_SIZE + 0.06, 0.08, 0.08);
    const rimZ = new THREE.BoxGeometry(0.08, 0.08, ARENA_SIZE + 0.06);
    for (const z of [-ARENA_HALF, ARENA_HALF]) {
      const m = new THREE.Mesh(rimX, rimMat);
      m.position.set(0, -0.02, z);
      this.scene.add(m);
    }
    for (const x of [-ARENA_HALF, ARENA_HALF]) {
      const m = new THREE.Mesh(rimZ, rimMat);
      m.position.set(x, -0.02, 0);
      this.scene.add(m);
    }

    // Center court tactical markings
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.2,
    });
    const centerRing = new THREE.Mesh(new THREE.RingGeometry(3.8, 3.96, 48), ringMat);
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.01;
    this.scene.add(centerRing);

    const outerRing = new THREE.Mesh(new THREE.RingGeometry(9.2, 9.3, 64), ringMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.01;
    this.scene.add(outerRing);

    const diagLine = new THREE.Mesh(new THREE.PlaneGeometry(0.12, ARENA_SIZE - 1.5), ringMat);
    diagLine.rotation.x = -Math.PI / 2;
    diagLine.rotation.z = Math.PI / 4;
    diagLine.position.y = 0.01;
    this.scene.add(diagLine);

    // Subtle spawn pad decals
    this.addSpawnPad(-8.2, -6.2, 0x2ea2ff);
    this.addSpawnPad(8.2, 6.2, 0xff8e2b);
  }

  private addSpawnPad(x: number, z: number, color: number): void {
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.015, z);
    this.scene.add(pad);
  }

  private buildDistantSkyline(): void {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x161f2d,
      roughness: 0.9,
      metalness: 0.1,
    });
    const litMat = new THREE.MeshBasicMaterial({ color: 0xffc670 });
    const cyanLitMat = new THREE.MeshBasicMaterial({ color: 0x3ad1ff });

    const ringCount = 24;
    for (let i = 0; i < ringCount; i++) {
      const angle = (i / ringCount) * Math.PI * 2;
      const dist = 28 + (i % 4) * 7.5;
      const w = 5 + ((i * 7) % 6);
      const d = 5 + ((i * 5) % 5);
      const h = 18 + ((i * 11) % 24);
      const yTop = -3.5 - ((i * 3) % 8);

      const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), towerMat);
      tower.position.set(Math.cos(angle) * dist, yTop - h * 0.5, Math.sin(angle) * dist);
      this.scene.add(tower);

      // Tiny rooftop beacon light
      if (i % 2 === 0) {
        const beacon = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.45, 0.45),
          i % 4 === 0 ? cyanLitMat : litMat
        );
        beacon.position.set(tower.position.x, yTop + 0.3, tower.position.z);
        this.scene.add(beacon);
      }
    }
  }

  private buildObstacles(): void {
    for (const obs of ARENA_OBSTACLES) {
      if (obs.kind === "tall_pillar") {
        this.buildTallPillar(obs);
      } else if (obs.kind === "low_ac") {
        this.buildAcUnit(obs);
      } else {
        this.buildCrate(obs);
      }
    }
  }

  private buildCrate(obs: ObstacleDef): void {
    const group = new THREE.Group();
    group.position.set(obs.x, 0, obs.z);

    // Main crate body
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w, obs.h, obs.d),
      new THREE.MeshStandardMaterial({ color: 0xce6a24, roughness: 0.72, metalness: 0.12 })
    );
    body.position.y = obs.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Dark steel frame cap + corner straps
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x242c36,
      roughness: 0.55,
      metalness: 0.45,
    });
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(obs.w + 0.08, 0.12, obs.d + 0.08), frameMat);
    topCap.position.y = obs.h - 0.04;
    topCap.castShadow = true;
    topCap.receiveShadow = true;
    group.add(topCap);

    // Vaultable cyan neon indicator trim along top rim
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x2cf2ff });
    const trim = new THREE.Mesh(new THREE.BoxGeometry(obs.w + 0.02, 0.05, obs.d + 0.02), glowMat);
    trim.position.y = obs.h + 0.025;
    group.add(trim);

    // Diagonal shipping tape cross on sides
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0xe8d9be, roughness: 0.85 });
    const tape = new THREE.Mesh(new THREE.BoxGeometry(obs.w * 0.5, 0.18, obs.d + 0.02), tapeMat);
    tape.position.y = obs.h * 0.5;
    group.add(tape);

    this.scene.add(group);
  }

  private buildAcUnit(obs: ObstacleDef): void {
    const group = new THREE.Group();
    group.position.set(obs.x, 0, obs.z);

    // Housing
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w, obs.h, obs.d),
      new THREE.MeshStandardMaterial({ color: 0x768392, roughness: 0.55, metalness: 0.35 })
    );
    body.position.y = obs.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Vent slats on sides
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x2b333d, roughness: 0.7 });
    for (let i = 0; i < 3; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(obs.w * 0.78, 0.09, obs.d + 0.03), slatMat);
      slat.position.y = 0.25 + i * 0.22;
      group.add(slat);
    }

    // Fan ring & spinning blades on top
    const fanRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.06, 20),
      new THREE.MeshStandardMaterial({ color: 0x222933, roughness: 0.4, metalness: 0.6 })
    );
    fanRim.position.set(-0.35, obs.h + 0.02, 0);
    group.add(fanRim);

    const fanBladeGroup = new THREE.Group();
    fanBladeGroup.position.set(-0.35, obs.h + 0.055, 0);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xc2d0de, roughness: 0.35, metalness: 0.5 });
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.02, 0.16), bladeMat);
      blade.rotation.y = (b * Math.PI) / 3;
      fanBladeGroup.add(blade);
    }
    group.add(fanBladeGroup);
    this.acFans.push(fanBladeGroup);

    // Vaultable cyan corner trim
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x2cf2ff });
    const trim = new THREE.Mesh(new THREE.BoxGeometry(obs.w + 0.02, 0.05, obs.d + 0.02), glowMat);
    trim.position.y = obs.h + 0.025;
    group.add(trim);

    this.scene.add(group);
  }

  private buildTallPillar(obs: ObstacleDef): void {
    const group = new THREE.Group();
    group.position.set(obs.x, 0, obs.z);

    // Main concrete column
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w, obs.h, obs.d),
      new THREE.MeshStandardMaterial({ color: 0x4d5663, roughness: 0.85, metalness: 0.08 })
    );
    body.position.y = obs.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Hazard base band (signals wall-slam surface!)
    const baseBand = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w + 0.05, 0.52, obs.d + 0.05),
      new THREE.MeshStandardMaterial({ color: 0xf2b824, roughness: 0.6 })
    );
    baseBand.position.y = 0.26;
    baseBand.castShadow = true;
    group.add(baseBand);

    // Steel collar + grapple anchor glow at y = 2.15m
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w + 0.1, 0.22, obs.d + 0.1),
      new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.4, metalness: 0.7 })
    );
    collar.position.y = 2.15;
    group.add(collar);

    const anchorGlow = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w + 0.14, 0.08, obs.d + 0.14),
      new THREE.MeshBasicMaterial({ color: 0xffd447 })
    );
    anchorGlow.position.y = 2.15;
    group.add(anchorGlow);

    // Concrete crown cap
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(obs.w + 0.18, 0.2, obs.d + 0.18),
      new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.65, metalness: 0.25 })
    );
    cap.position.y = obs.h + 0.06;
    cap.castShadow = true;
    group.add(cap);

    this.scene.add(group);
  }

  private buildAimReticle(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.36, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.08, 12),
      new THREE.MeshBasicMaterial({ color: 0x2cf2ff, transparent: true, opacity: 0.95 })
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.045;
    g.add(dot);

    return g;
  }

  private buildGrappleReticle(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2cf2ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 4), mat);
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);

    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd447 })
    );
    beacon.position.y = 0.32;
    g.add(beacon);

    return g;
  }

  public updateGrapplePreview(
    visible: boolean,
    fromX = 0,
    fromY = 0,
    fromZ = 0,
    toX = 0,
    toY = 0,
    toZ = 0
  ): void {
    this.grappleReticle.visible = visible;
    this.grapplePreviewLine.visible = visible;
    if (!visible) return;

    this.grappleReticle.position.set(toX, toY, toZ);
    this.grappleReticle.rotation.y += 0.05;

    const pos = this.grapplePreviewGeo.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, fromX, fromY + 1.0, fromZ);
    pos.setXYZ(1, toX, toY, toZ);
    pos.needsUpdate = true;
    this.grapplePreviewLine.computeLineDistances();
  }

  /**
   * Creates a stylized Street Parkour Courier placeholder with unmistakable facing:
   * capsule torso, bright front visor (+Z), diagonal messenger bag on back (-Z), and trailing strap.
   */
  public createCourierRig(slot: number): CourierRig {
    const baseColor = slot === 0 ? 0x2ea2ff : 0xff8e2b;
    const accentColor = slot === 0 ? 0x2cf2ff : 0xffd447;

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // Legs / sneakers base
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1d232e, roughness: 0.7 });
    const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.24), legMat);
    leftLeg.position.set(-0.15, 0.21, 0);
    leftLeg.castShadow = true;
    bodyGroup.add(leftLeg);

    const rightLeg = leftLeg.clone();
    rightLeg.position.x = 0.15;
    bodyGroup.add(rightLeg);

    // Main stylized capsule torso (jacket)
    const jacketMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.42,
      metalness: 0.15,
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.52, 8, 16), jacketMat);
    torso.position.y = 0.92;
    torso.castShadow = true;
    torso.receiveShadow = true;
    bodyGroup.add(torso);

    // Helmet / Head sphere
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xeef4ff, roughness: 0.35, metalness: 0.2 })
    );
    helmet.position.set(0, 1.5, 0.02);
    helmet.castShadow = true;
    bodyGroup.add(helmet);

    // Directional glowing visor on +Z front face (unmistakable aim direction!)
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.14, 0.18),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.85,
        roughness: 0.15,
      })
    );
    visor.position.set(0, 1.52, 0.21);
    bodyGroup.add(visor);

    // Messenger Bag strapped across back (-Z)
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.42, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6, metalness: 0.25 })
    );
    bag.position.set(0, 0.96, -0.34);
    bag.rotation.z = -0.18;
    bag.castShadow = true;
    bodyGroup.add(bag);

    const bagFlap = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.12, 0.3),
      new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.45 })
    );
    bagFlap.position.set(0, 1.13, -0.34);
    bagFlap.rotation.z = -0.18;
    bodyGroup.add(bagFlap);

    // Fluttering courier strap tail used for Strap Swing visual telegraph
    const strapTail = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.07, 0.62),
      new THREE.MeshStandardMaterial({
        color: 0xffd447,
        emissive: 0x553b00,
        emissiveIntensity: 0.4,
      })
    );
    strapTail.position.set(0.38, 0.98, 0.12);
    bodyGroup.add(strapTail);

    // Grounded contact ring / directional arrow under feet
    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(PLAYER_RADIUS * 0.95, PLAYER_RADIUS * 1.18, 28),
      new THREE.MeshBasicMaterial({ color: baseColor, transparent: true, opacity: 0.72 })
    );
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.03;
    root.add(baseRing);

    const dirChevron = new THREE.Mesh(
      new THREE.ConeGeometry(0.15, 0.28, 3),
      new THREE.MeshBasicMaterial({ color: accentColor })
    );
    dirChevron.rotation.x = Math.PI / 2;
    dirChevron.position.set(0, 0.06, PLAYER_RADIUS + 0.24);
    root.add(dirChevron);

    // Passive telegraph: pulsing gold ring during Wall-Kick Reflex 0.8s window
    const wallKickRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.92, 6),
      new THREE.MeshBasicMaterial({
        color: 0xffd447,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      })
    );
    wallKickRing.rotation.x = -Math.PI / 2;
    wallKickRing.position.y = 0.08;
    wallKickRing.visible = false;
    root.add(wallKickRing);

    // Vault speed boost ring (+30% move speed)
    const speedRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.66, 24),
      new THREE.MeshBasicMaterial({
        color: 0x2cf2ff,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
    );
    speedRing.rotation.x = -Math.PI / 2;
    speedRing.position.y = 0.14;
    speedRing.visible = false;
    root.add(speedRing);

    // Stun halo (wall-slam stun stars)
    const stunHalo = new THREE.Group();
    stunHalo.position.y = 2.02;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffd447 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), starMat);
      star.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      stunHalo.add(star);
    }
    stunHalo.visible = false;
    root.add(stunHalo);

    // Active grapple tether line (rendered in world space via scene)
    const grappleGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const grappleLine = new THREE.Line(
      grappleGeo,
      new THREE.LineBasicMaterial({ color: 0xffd447, linewidth: 2 })
    );
    grappleLine.visible = false;
    this.scene.add(grappleLine);

    this.scene.add(root);

    return {
      root,
      bodyGroup,
      strapTail,
      wallKickRing,
      speedRing,
      stunHalo,
      grappleLine,
      grappleGeo,
      baseColor,
    };
  }

  public removeCourierRig(rig: CourierRig): void {
    this.scene.remove(rig.root);
    this.scene.remove(rig.grappleLine);
    rig.grappleGeo.dispose();
  }

  public createParcelMesh(): THREE.Group {
    const g = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.44, 0.56),
      new THREE.MeshStandardMaterial({
        color: 0xf4a24d,
        emissive: 0x5c2d00,
        emissiveIntensity: 0.35,
        roughness: 0.55,
      })
    );
    box.castShadow = true;
    g.add(box);

    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.1, 0.58),
      new THREE.MeshBasicMaterial({ color: 0x2cf2ff })
    );
    g.add(tape);

    this.scene.add(g);
    return g;
  }

  public updateAmbient(dt: number): void {
    for (const fan of this.acFans) {
      fan.rotation.y += dt * 7.5;
    }
  }
}
