/**
 * Single-Canvas 2.5D Three.js Tactical Battlefield Engine (v2 — Game-Grade)
 *
 * Powers the live interactive Arknights street map:
 *  - Up to 10 simultaneous animated 3D voxel operators on ONE WebGL context
 *    (Player's 3-Operator Squad in trail formation + nearby live/patrolling Doctors)
 *  - Sky-drop tactical light pillar + landing shockwave on spawn / operator swap
 *  - Soft grounded contact shadows + rotating PRTS radar pedestals
 *  - 3D glowing collectible Supply Crates (Sanity & Clues 1-7) hovering & spinning on the map
 *  - Full-map expanding 3D Sonar Shockwave ring
 *  - Curved 3D parabolic energy arc beams + impact shockwave rings
 *  - Offscreen-safe preserveDrawingBuffer=true so users can capture live 3D Tactical Share Posters!
 */
import * as THREE from 'three';
import {
  instantiate,
  setMotion,
  type ActorInstance,
} from './operatorStage';
import type { StageDisplayMode, StageMotionMode } from '../types';

export interface MapUnitDescriptor {
  id: string;
  glb: string;
  fallbackPortraitUrl?: string;
  accentColor: string;
  isSelf: boolean;
  isSquadMate?: boolean;
  screenX: number;
  screenY: number;
  headingYaw: number;
  motion: StageMotionMode;
  selected: boolean;
  scalePx: number;
}

export interface MapCrateDescriptor {
  id: string;
  screenX: number;
  screenY: number;
  color: string;
  kind: 'sanity' | 'clue';
  scalePx: number;
}

interface ActiveUnit {
  id: string;
  glb: string;
  anchor: THREE.Group;
  tilt: THREE.Group;
  yawGroup: THREE.Group;
  pedestal: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  shadow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  dropBeam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  dropStart: number;
  actor: ActorInstance | null;
  fallbackSprite: THREE.Sprite | null;
  currentYaw: number;
  targetYaw: number;
  currentMotion: StageMotionMode;
  celebrateUntil: number;
  isSelf: boolean;
  loadToken: number;
}

interface ActiveCrate {
  id: string;
  group: THREE.Group;
  cube: THREE.Mesh;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  color: string;
}

interface EnergyBeamFX {
  group: THREE.Group;
  orb: THREE.Mesh;
  line: THREE.Line;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  start: THREE.Vector2;
  end: THREE.Vector2;
  startTime: number;
  duration: number;
}

interface ShockwaveFX {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  startTime: number;
  duration: number;
  maxScale: number;
}

function makeUnitPedestal(colorHex: string, isSelf: boolean): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color(colorHex) },
      boost: { value: isSelf ? 1.1 : 0.72 },
    },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vPos;
      uniform float time;
      uniform vec3 tint;
      uniform float boost;
      void main() {
        float r = length(vPos);
        float a = atan(vPos.y, vPos.x);
        float outer = smoothstep(0.085, 0.0, abs(r - 2.05)) * 0.95;
        float inner = smoothstep(0.06, 0.0, abs(r - 1.42)) * 0.55;
        float ticks = step(0.83, fract(a * 16.0 / 6.283185 + time * 0.16))
                    * smoothstep(0.14, 0.0, abs(r - 1.75)) * 0.85;
        float sweep = smoothstep(0.95, 0.0, mod(a + time * 1.8, 6.283185)) * smoothstep(2.05, 0.3, r) * 0.28;
        float glow = exp(-r * r * 0.42) * 0.48;
        float alpha = (outer + inner + ticks + sweep + glow) * smoothstep(2.55, 1.9, r) * boost;
        vec3 col = mix(vec3(1.0), tint, 0.76);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 5.5), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  return mesh;
}

function makeWaypointBeacon(): {
  group: THREE.Group;
  ringMat: THREE.ShaderMaterial;
  diamond: THREE.Mesh;
} {
  const group = new THREE.Group();
  const ringMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color('#00e5ff') },
    },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vPos;
      uniform float time;
      uniform vec3 tint;
      void main() {
        float r = length(vPos);
        float wave = fract(time * 1.6);
        float pulse = smoothstep(0.15, 0.0, abs(r - (0.35 + wave * 1.95))) * (1.0 - wave);
        float core = smoothstep(0.1, 0.0, abs(r - 0.85)) * 0.95;
        float crossH = smoothstep(0.05, 0.0, abs(vPos.y)) * smoothstep(1.4, 0.25, abs(vPos.x)) * 0.45;
        float crossV = smoothstep(0.05, 0.0, abs(vPos.x)) * smoothstep(1.4, 0.25, abs(vPos.y)) * 0.45;
        float alpha = (pulse + core + crossH + crossV) * smoothstep(2.5, 1.85, r);
        gl_FragColor = vec4(mix(vec3(1.0), tint, 0.75), clamp(alpha, 0.0, 0.96));
      }
    `,
  });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), ringMat);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);

  const diamondGeo = new THREE.OctahedronGeometry(0.5, 0);
  const diamondMat = new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    wireframe: true,
    transparent: true,
    opacity: 0.95,
  });
  const diamond = new THREE.Mesh(diamondGeo, diamondMat);
  diamond.position.y = 1.7;
  group.add(diamond);

  group.visible = false;
  return { group, ringMat, diamond };
}

function makeHologramMat(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color('#00e5ff') },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying float vLocalY;
      void main() {
        vLocalY = position.y;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying float vLocalY;
      uniform float time;
      uniform vec3 tint;
      void main() {
        float rim = pow(1.0 - abs(vNormalW.z), 1.8);
        float scan = 0.62 + 0.38 * sin(vLocalY * 18.0 - time * 5.0);
        vec3 col = mix(tint * 0.6, vec3(0.95, 1.0, 1.0), rim * 0.75);
        gl_FragColor = vec4(col, clamp(0.42 + rim * 0.5, 0.35, 0.95) * scan);
      }
    `,
  });
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

export class TacticalMapScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private width = 1;
  private height = 1;
  private units = new Map<string, ActiveUnit>();
  private crates = new Map<string, ActiveCrate>();
  private originalMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private hologramMat: THREE.ShaderMaterial;
  private displayMode: StageDisplayMode = 'standard';

  private waypoint: ReturnType<typeof makeWaypointBeacon>;
  private routeLine: THREE.Line;
  private linkLine: THREE.Line;
  private beams: EnergyBeamFX[] = [];
  private shockwaves: ShockwaveFX[] = [];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      // Needed so the "📸 生成战术打卡海报" button can capture the live 3D squad crisp!
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
    this.camera.position.set(0, 0, 600);
    this.camera.lookAt(0, 0, 0);

    // High-contrast studio battlefield lighting so voxel colors pop vividly
    const hemi = new THREE.HemisphereLight(0xfffcf5, 0x263954, 2.15);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(-220, 320, 480);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x00e5ff, 2.1);
    rim.position.set(280, -120, -240);
    this.scene.add(rim);

    this.hologramMat = makeHologramMat();

    this.waypoint = makeWaypointBeacon();
    this.scene.add(this.waypoint.group);

    const routeGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const routeMat = new THREE.LineDashedMaterial({
      color: '#00e5ff',
      dashSize: 10,
      gapSize: 6,
      transparent: true,
      opacity: 0.9,
    });
    this.routeLine = new THREE.Line(routeGeo, routeMat);
    this.routeLine.visible = false;
    this.scene.add(this.routeLine);

    const linkGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const linkMat = new THREE.LineDashedMaterial({
      color: '#ffde00',
      dashSize: 8,
      gapSize: 5,
      transparent: true,
      opacity: 0.85,
    });
    this.linkLine = new THREE.Line(linkGeo, linkMat);
    this.linkLine.visible = false;
    this.scene.add(this.linkLine);
  }

  resize(w: number, h: number) {
    if (this.disposed || w <= 0 || h <= 0) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.left = -w / 2;
    this.camera.right = w / 2;
    this.camera.top = h / 2;
    this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
  }

  setDisplayMode(mode: StageDisplayMode) {
    this.displayMode = mode;
    for (const u of this.units.values()) {
      if (u.actor) this.applyDisplayMode(u.actor, mode);
    }
  }

  private applyDisplayMode(actor: ActorInstance, mode: StageDisplayMode) {
    actor.root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || obj.userData.joint) return;
      const mesh = obj as THREE.Mesh;
      if (!this.originalMaterials.has(mesh)) {
        this.originalMaterials.set(mesh, mesh.material);
      }
      if (mode === 'hologram') {
        mesh.material = this.hologramMat;
      } else {
        const orig = this.originalMaterials.get(mesh);
        if (orig) mesh.material = orig;
      }
    });
  }

  private toSceneXY(screenX: number, screenY: number): [number, number] {
    return [screenX - this.width / 2, this.height / 2 - screenY];
  }

  /** Spawns an expanding 3D shockwave ring (used for Sonar Pulse, Crate Pickup, Sky-Drop Landing) */
  spawnShockwave(screenX: number, screenY: number, colorHex = '#00e5ff', maxScale = 36, duration = 1.25) {
    if (this.disposed) return;
    const [sx, sy] = this.toSceneXY(screenX, screenY);
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(10, 14, 48),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(sx, sy, 20);
    this.scene.add(mesh);
    this.shockwaves.push({
      mesh,
      startTime: performance.now() / 1000,
      duration,
      maxScale,
    });
  }

  syncCrates(descriptors: MapCrateDescriptor[]) {
    if (this.disposed) return;
    const activeIds = new Set(descriptors.map((d) => d.id));

    for (const [id, c] of this.crates) {
      if (!activeIds.has(id)) {
        this.scene.remove(c.group);
        c.cube.geometry.dispose();
        (c.cube.material as THREE.Material).dispose();
        c.ring.geometry.dispose();
        c.ring.material.dispose();
        this.crates.delete(id);
      }
    }

    for (const d of descriptors) {
      let c = this.crates.get(d.id);
      if (!c) {
        const group = new THREE.Group();
        const tilt = new THREE.Group();
        tilt.rotation.x = 0.36;

        const col = new THREE.Color(d.color);
        const cubeGeo = d.kind === 'sanity'
          ? new THREE.OctahedronGeometry(0.95, 0)
          : new THREE.BoxGeometry(1.3, 1.3, 1.3);
        const cubeMat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.55,
          roughness: 0.2,
          metalness: 0.4,
        });
        const cube = new THREE.Mesh(cubeGeo, cubeMat);
        cube.position.y = 1.85;
        // Crisp wireframe shell for Rhodes tactical crate vibe
        const wire = new THREE.Mesh(
          d.kind === 'sanity' ? new THREE.OctahedronGeometry(1.18, 0) : new THREE.BoxGeometry(1.58, 1.58, 1.58),
          new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.55 }),
        );
        cube.add(wire);
        tilt.add(cube);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.15, 1.5, 28),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.78,
            side: THREE.DoubleSide,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        tilt.add(ring);

        group.add(tilt);
        this.scene.add(group);
        c = { id: d.id, group, cube, ring, color: d.color };
        this.crates.set(d.id, c);
      }

      const [sx, sy] = this.toSceneXY(d.screenX, d.screenY);
      const zSort = (d.screenY - this.height / 2) * 0.08 - 2;
      c.group.position.set(sx, sy, zSort);
      c.group.scale.setScalar(d.scalePx * 0.85);
    }
  }

  syncUnits(descriptors: MapUnitDescriptor[], nowSec: number) {
    if (this.disposed) return;
    const activeIds = new Set(descriptors.map((d) => d.id));

    for (const [id, u] of this.units) {
      if (!activeIds.has(id)) {
        u.actor?.mixer.stopAllAction();
        u.pedestal.geometry.dispose();
        u.pedestal.material.dispose();
        u.shadow.geometry.dispose();
        u.shadow.material.dispose();
        u.dropBeam.geometry.dispose();
        u.dropBeam.material.dispose();
        this.scene.remove(u.anchor);
        this.units.delete(id);
      }
    }

    for (const desc of descriptors) {
      let unit = this.units.get(desc.id);
      if (!unit) {
        const anchor = new THREE.Group();
        const tilt = new THREE.Group();
        tilt.rotation.x = 0.36;

        // Soft dark grounded contact shadow so character feels planted on the map street
        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(1.35, 24),
          new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
          }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.02;
        tilt.add(shadow);

        const pedestal = makeUnitPedestal(desc.accentColor, desc.isSelf);
        tilt.add(pedestal);

        // Tactical Sky-Drop Beam (plays for 0.85s when operator deploys!)
        const dropBeam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 1.3, 24, 16, 1, true),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(desc.accentColor),
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        dropBeam.position.y = 12;
        tilt.add(dropBeam);

        const yawGroup = new THREE.Group();
        tilt.add(yawGroup);
        anchor.add(tilt);
        this.scene.add(anchor);

        unit = {
          id: desc.id,
          glb: '',
          anchor,
          tilt,
          yawGroup,
          pedestal,
          shadow,
          dropBeam,
          dropStart: nowSec,
          actor: null,
          fallbackSprite: null,
          currentYaw: desc.headingYaw,
          targetYaw: desc.headingYaw,
          currentMotion: desc.motion,
          celebrateUntil: 0,
          isSelf: desc.isSelf,
          loadToken: 0,
        };
        this.units.set(desc.id, unit);
      }

      const [sx, sy] = this.toSceneXY(desc.screenX, desc.screenY);
      const zSort =
        (desc.screenY - this.height / 2) * 0.08 +
        (desc.isSelf ? 6 : desc.isSquadMate ? 4 : 0);
      unit.anchor.position.set(sx, sy, zSort);
      unit.anchor.scale.setScalar(desc.scalePx);
      unit.targetYaw = desc.headingYaw;
      unit.pedestal.material.uniforms.tint.value.set(desc.accentColor);
      unit.pedestal.material.uniforms.boost.value =
        desc.selected || desc.isSelf || unit.celebrateUntil > nowSec ? 1.15 : desc.isSquadMate ? 0.85 : 0.72;

      if (unit.glb !== desc.glb) {
        unit.glb = desc.glb;
        unit.dropStart = nowSec;
        unit.dropBeam.material.color.set(desc.accentColor);
        const token = ++unit.loadToken;
        const targetUnit = unit;
        const dropX = desc.screenX;
        const dropY = desc.screenY;
        const dropColor = desc.accentColor;
        const portraitUrl = desc.fallbackPortraitUrl;

        instantiate(desc.glb)
          .then((inst) => {
            if (this.disposed || token !== targetUnit.loadToken || !this.units.has(targetUnit.id)) {
              return;
            }
            if (targetUnit.fallbackSprite) {
              targetUnit.tilt.remove(targetUnit.fallbackSprite);
              targetUnit.fallbackSprite.material.map?.dispose();
              targetUnit.fallbackSprite.material.dispose();
              targetUnit.fallbackSprite = null;
            }
            if (targetUnit.actor) {
              targetUnit.actor.mixer.stopAllAction();
              targetUnit.yawGroup.remove(targetUnit.actor.root);
            }
            const s = 5 / Math.max(inst.size.y, 0.01);
            inst.root.scale.setScalar(s);
            inst.root.position.set(-inst.center.x * s, -inst.box.min.y * s, -inst.center.z * s);
            setMotion(inst, targetUnit.currentMotion);
            targetUnit.yawGroup.add(inst.root);
            targetUnit.actor = inst;
            targetUnit.dropStart = performance.now() / 1000;
            if (this.displayMode === 'hologram') {
              this.applyDisplayMode(inst, 'hologram');
            }
            if (desc.isSelf || desc.isSquadMate) {
              this.spawnShockwave(dropX, dropY, dropColor, 6.5, 0.75);
            }
          })
          .catch(() => {
            if (
              !portraitUrl ||
              this.disposed ||
              token !== targetUnit.loadToken ||
              !this.units.has(targetUnit.id)
            ) {
              return;
            }
            const loader = new THREE.TextureLoader();
            loader.load(portraitUrl, (tex) => {
              if (this.disposed || token !== targetUnit.loadToken || !this.units.has(targetUnit.id)) {
                tex.dispose();
                return;
              }
              tex.colorSpace = THREE.SRGBColorSpace;
              if (targetUnit.fallbackSprite) {
                targetUnit.tilt.remove(targetUnit.fallbackSprite);
                targetUnit.fallbackSprite.material.map?.dispose();
                targetUnit.fallbackSprite.material.dispose();
              }
              const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
              const sprite = new THREE.Sprite(mat);
              sprite.scale.set(4.8, 4.8, 1);
              sprite.position.set(0, 2.55, 0.2);
              targetUnit.tilt.add(sprite);
              targetUnit.fallbackSprite = sprite;
            });
          });
      }

      const desiredMotion: StageMotionMode =
        unit.celebrateUntil > nowSec ? 'rig' : desc.motion;
      if (unit.actor && unit.currentMotion !== desiredMotion) {
        unit.currentMotion = desiredMotion;
        setMotion(unit.actor, desiredMotion);
      } else if (!unit.actor) {
        unit.currentMotion = desiredMotion;
      }
    }
  }

  triggerUnitCelebrate(unitId: string, durationSec = 2.4) {
    const u = this.units.get(unitId);
    if (!u) return;
    u.celebrateUntil = performance.now() / 1000 + durationSec;
    if (u.actor) {
      const hasRig = u.actor.clips.some((c) => c.name === 'Rig_Test');
      const nextMode: StageMotionMode = hasRig ? 'rig' : 'run';
      u.currentMotion = nextMode;
      setMotion(u.actor, nextMode);
    }
  }

  setWaypoint(
    fromScreen: { x: number; y: number } | null,
    toScreen: { x: number; y: number } | null,
    scalePx = 15,
  ) {
    if (!fromScreen || !toScreen) {
      this.waypoint.group.visible = false;
      this.routeLine.visible = false;
      return;
    }
    const [fx, fy] = this.toSceneXY(fromScreen.x, fromScreen.y);
    const [tx, ty] = this.toSceneXY(toScreen.x, toScreen.y);

    this.waypoint.group.visible = true;
    this.waypoint.group.position.set(tx, ty, 2);
    this.waypoint.group.rotation.x = 0.36;
    this.waypoint.group.scale.setScalar(scalePx * 0.85);

    this.routeLine.visible = true;
    const pos = this.routeLine.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, fx, fy, 1);
    pos.setXYZ(1, tx, ty, 1);
    pos.needsUpdate = true;
    this.routeLine.computeLineDistances();
  }

  setProximityLink(
    fromScreen: { x: number; y: number } | null,
    toScreen: { x: number; y: number } | null,
    colorHex = '#ffde00',
  ) {
    if (!fromScreen || !toScreen) {
      this.linkLine.visible = false;
      return;
    }
    const [fx, fy] = this.toSceneXY(fromScreen.x, fromScreen.y);
    const [tx, ty] = this.toSceneXY(toScreen.x, toScreen.y);
    this.linkLine.visible = true;
    (this.linkLine.material as THREE.LineDashedMaterial).color.set(colorHex);
    const pos = this.linkLine.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, fx, fy, 3);
    pos.setXYZ(1, tx, ty, 3);
    pos.needsUpdate = true;
    this.linkLine.computeLineDistances();
  }

  fireBeam(
    fromScreen: { x: number; y: number },
    toScreen: { x: number; y: number },
    colorHex = '#ffde00',
    duration = 1.05,
  ) {
    const [fx, fy] = this.toSceneXY(fromScreen.x, fromScreen.y);
    const [tx, ty] = this.toSceneXY(toScreen.x, toScreen.y);
    const start = new THREE.Vector2(fx, fy + 32);
    const end = new THREE.Vector2(tx, ty + 32);
    const color = new THREE.Color(colorHex);

    const group = new THREE.Group();
    const pts: THREE.Vector3[] = [];
    const midX = (start.x + end.x) / 2;
    const dist = start.distanceTo(end);
    const arcH = Math.min(160, Math.max(55, dist * 0.34));
    const midY = (start.y + end.y) / 2 + arcH;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const inv = 1 - u;
      pts.push(
        new THREE.Vector3(
          inv * inv * start.x + 2 * inv * u * midX + u * u * end.x,
          inv * inv * start.y + 2 * inv * u * midY + u * u * end.y,
          45,
        ),
      );
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    group.add(line);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(8, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    orb.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(14, 12, 10),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }),
      ),
    );
    orb.position.set(start.x, start.y, 48);
    group.add(orb);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(8, 15, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide }),
    );
    ring.position.set(tx, ty, 40);
    group.add(ring);

    this.scene.add(group);
    this.beams.push({
      group,
      orb,
      line,
      ring,
      start,
      end,
      startTime: performance.now() / 1000,
      duration,
    });
  }

  render(t: number) {
    if (this.disposed) return;
    const nowSec = performance.now() / 1000;

    this.hologramMat.uniforms.time.value = t;
    this.waypoint.ringMat.uniforms.time.value = t;
    this.waypoint.diamond.rotation.y = t * 2.4;
    this.waypoint.diamond.position.y = 1.7 + Math.sin(t * 4.5) * 0.28;

    // Animate glowing collectible crates
    for (const c of this.crates.values()) {
      c.cube.rotation.y = t * 1.9;
      c.cube.rotation.x = Math.sin(t * 1.4) * 0.25;
      c.cube.position.y = 1.85 + Math.sin(t * 3.4) * 0.35;
      const pulse = 0.85 + Math.sin(t * 4.2) * 0.18;
      c.ring.scale.setScalar(pulse);
    }

    // Animate 3D operators + sky-drop entrance animation
    for (const u of this.units.values()) {
      u.currentYaw = lerpAngle(u.currentYaw, u.targetYaw, 0.22);
      u.yawGroup.rotation.y = u.currentYaw;
      u.pedestal.material.uniforms.time.value = u.currentMotion === 'run' ? t * 3.0 : t;

      // Sky-drop beam + smooth landing bounce (0.65s duration)
      const dropAge = nowSec - u.dropStart;
      if (dropAge < 0.72) {
        const p = Math.min(1, dropAge / 0.42);
        const dropY = (1 - p) * (1 - p) * 14;
        u.yawGroup.position.y = dropY;
        const beamFade = Math.max(0, 1 - dropAge / 0.72);
        u.dropBeam.visible = true;
        u.dropBeam.material.opacity = beamFade * 0.55;
        u.dropBeam.scale.set(0.5 + (1 - beamFade) * 0.9, 1, 0.5 + (1 - beamFade) * 0.9);
      } else {
        u.yawGroup.position.y = 0;
        u.dropBeam.visible = false;
      }

      const a = u.actor;
      if (!a) continue;

      if (a.procedural) {
        const B = a.bones;
        const ph = t * Math.PI * 2 * 1.5;
        const s = Math.sin(ph);
        const c = Math.cos(ph);
        for (const [b, v] of a.bind) {
          b.quaternion.copy(v.q);
          b.position.copy(v.p);
        }
        const ax = new THREE.Vector3(1, 0, 0);
        const rotBone = (bone: THREE.Bone | undefined, angle: number) => {
          if (!bone) return;
          const bind = a.bind.get(bone);
          if (!bind) return;
          bone.quaternion.copy(bind.q).multiply(new THREE.Quaternion().setFromAxisAngle(ax, angle));
        };
        rotBone(B.spine, 0.16);
        rotBone(B.thighL, -0.78 * s);
        rotBone(B.thighR, 0.78 * s);
        rotBone(B.shinL, 0.2 + 0.88 * Math.max(0, c));
        rotBone(B.shinR, 0.2 + 0.88 * Math.max(0, -c));
        rotBone(B.upper_armL, 0.58 * s);
        rotBone(B.upper_armR, -0.58 * s);
        if (B.hips) {
          const bindHips = a.bind.get(B.hips);
          if (bindHips) B.hips.position.y = bindHips.p.y + Math.abs(c) * 0.06 * a.size.y;
        }
      } else {
        a.mixer.setTime(t % a.clipDuration);
        if (a.mode === 'run') {
          for (const b of [a.bones.root, a.bones.hips]) {
            if (b) {
              const p = a.bind.get(b)?.p;
              if (p) {
                b.position.x = p.x;
                b.position.z = p.z;
              }
            }
          }
        }
      }
    }

    // Update curved 3D energy beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      const p = (nowSec - b.startTime) / b.duration;
      if (p >= 1) {
        this.scene.remove(b.group);
        b.line.geometry.dispose();
        (b.line.material as THREE.Material).dispose();
        b.orb.geometry.dispose();
        (b.orb.material as THREE.Material).dispose();
        b.ring.geometry.dispose();
        b.ring.material.dispose();
        this.beams.splice(i, 1);
        continue;
      }
      const travel = Math.min(1, p / 0.6);
      const midX = (b.start.x + b.end.x) / 2;
      const dist = b.start.distanceTo(b.end);
      const arcH = Math.min(160, Math.max(55, dist * 0.34));
      const midY = (b.start.y + b.end.y) / 2 + arcH;
      const inv = 1 - travel;
      b.orb.position.set(
        inv * inv * b.start.x + 2 * inv * travel * midX + travel * travel * b.end.x,
        inv * inv * b.start.y + 2 * inv * travel * midY + travel * travel * b.end.y,
        48,
      );
      b.orb.visible = travel < 1;
      (b.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, 1 - p * 1.15);
      if (p > 0.56) {
        const imp = (p - 0.56) / 0.44;
        b.ring.scale.setScalar(1 + imp * 4.5);
        b.ring.material.opacity = (1 - imp) * 0.92;
      }
    }

    // Update expanding 3D shockwave rings (Sonar Pulse / Crate Pickup / Drop-In)
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      const p = (nowSec - sw.startTime) / sw.duration;
      if (p >= 1) {
        this.scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - p, 2.2);
      sw.mesh.scale.setScalar(1 + ease * sw.maxScale);
      sw.mesh.material.opacity = (1 - p) * 0.85;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const u of this.units.values()) {
      u.actor?.mixer.stopAllAction();
      u.pedestal.geometry.dispose();
      u.pedestal.material.dispose();
      u.shadow.geometry.dispose();
      u.shadow.material.dispose();
      u.dropBeam.geometry.dispose();
      u.dropBeam.material.dispose();
    }
    this.units.clear();
    for (const c of this.crates.values()) {
      c.cube.geometry.dispose();
      (c.cube.material as THREE.Material).dispose();
      c.ring.geometry.dispose();
      c.ring.material.dispose();
    }
    this.crates.clear();
    for (const sw of this.shockwaves) {
      sw.mesh.geometry.dispose();
      sw.mesh.material.dispose();
    }
    this.shockwaves = [];
    this.routeLine.geometry.dispose();
    (this.routeLine.material as THREE.Material).dispose();
    this.linkLine.geometry.dispose();
    (this.linkLine.material as THREE.Material).dispose();
    this.hologramMat.dispose();
    this.renderer.dispose();
  }
}
