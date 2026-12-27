/**
 * Single-Canvas 2.5D Three.js Tactical Map Engine
 *
 * Renders up to 8 live animated 3D voxel operators (player + nearby Doctors)
 * directly synchronized with a Leaflet map using ONE WebGLRenderer and an
 * OrthographicCamera mapped 1:1 to Leaflet container pixel coordinates.
 *
 * Also renders 3D tactical FX directly on the map:
 *  - Per-operator glowing PRTS radar pedestal rings
 *  - Click-to-move waypoint beacon + route line
 *  - Proximity tactical link beam between player and nearby/targeted Doctor
 *  - Curved 3D energy arc beams + impact shockwaves (Sanity / Invite / Greet)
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
  accentColor: string;
  isSelf: boolean;
  screenX: number;
  screenY: number;
  headingYaw: number;
  motion: StageMotionMode;
  selected: boolean;
  scalePx: number;
}

interface ActiveUnit {
  id: string;
  glb: string;
  anchor: THREE.Group;
  tilt: THREE.Group;
  yawGroup: THREE.Group;
  pedestal: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  actor: ActorInstance | null;
  currentYaw: number;
  targetYaw: number;
  currentMotion: StageMotionMode;
  celebrateUntil: number;
  isSelf: boolean;
  loadToken: number;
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
  color: THREE.Color;
}

function makeUnitPedestal(colorHex: string, isSelf: boolean): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color(colorHex) },
      boost: { value: isSelf ? 1.0 : 0.65 },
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
        float outer = smoothstep(0.08, 0.0, abs(r - 1.95)) * 0.9;
        float inner = smoothstep(0.06, 0.0, abs(r - 1.35)) * 0.5;
        float ticks = step(0.84, fract(a * 16.0 / 6.283185 + time * 0.14))
                    * smoothstep(0.12, 0.0, abs(r - 1.68)) * 0.8;
        float glow = exp(-r * r * 0.45) * 0.42;
        float alpha = (outer + inner + ticks + glow) * smoothstep(2.45, 1.85, r) * boost;
        vec3 col = mix(vec3(1.0), tint, 0.78);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), mat);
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
        float wave = fract(time * 1.4);
        float pulse = smoothstep(0.14, 0.0, abs(r - (0.35 + wave * 1.85))) * (1.0 - wave);
        float core = smoothstep(0.09, 0.0, abs(r - 0.85)) * 0.9;
        float crossH = smoothstep(0.05, 0.0, abs(vPos.y)) * smoothstep(1.3, 0.25, abs(vPos.x)) * 0.4;
        float crossV = smoothstep(0.05, 0.0, abs(vPos.x)) * smoothstep(1.3, 0.25, abs(vPos.y)) * 0.4;
        float alpha = (pulse + core + crossH + crossV) * smoothstep(2.4, 1.8, r);
        gl_FragColor = vec4(mix(vec3(1.0), tint, 0.75), clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 5.0), ringMat);
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);

  const diamondGeo = new THREE.OctahedronGeometry(0.45, 0);
  const diamondMat = new THREE.MeshBasicMaterial({
    color: '#00e5ff',
    wireframe: true,
    transparent: true,
    opacity: 0.9,
  });
  const diamond = new THREE.Mesh(diamondGeo, diamondMat);
  diamond.position.y = 1.6;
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
        float scan = 0.6 + 0.4 * sin(vLocalY * 18.0 - time * 5.0);
        vec3 col = mix(tint * 0.6, vec3(0.92, 1.0, 1.0), rim * 0.75);
        gl_FragColor = vec4(col, clamp(0.42 + rim * 0.5, 0.35, 0.94) * scan);
      }
    `,
  });
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

export class TacticalMapScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private width = 1;
  private height = 1;
  private units = new Map<string, ActiveUnit>();
  private originalMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private hologramMat: THREE.ShaderMaterial;
  private displayMode: StageDisplayMode = 'standard';

  // Waypoint & Path FX
  private waypoint: ReturnType<typeof makeWaypointBeacon>;
  private routeLine: THREE.Line;
  private linkLine: THREE.Line;
  private beams: EnergyBeamFX[] = [];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
    this.camera.position.set(0, 0, 600);
    this.camera.lookAt(0, 0, 0);

    // Bright crisp tactical battlefield lighting
    const hemi = new THREE.HemisphereLight(0xfffaf0, 0x2a3b55, 2.0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.35);
    key.position.set(-220, 320, 460);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x00e5ff, 1.9);
    rim.position.set(280, -120, -240);
    this.scene.add(rim);

    this.hologramMat = makeHologramMat();

    // Waypoint beacon
    this.waypoint = makeWaypointBeacon();
    this.scene.add(this.waypoint.group);

    // Route line (self -> waypoint)
    const routeGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const routeMat = new THREE.LineDashedMaterial({
      color: '#00e5ff',
      dashSize: 10,
      gapSize: 6,
      transparent: true,
      opacity: 0.85,
    });
    this.routeLine = new THREE.Line(routeGeo, routeMat);
    this.routeLine.visible = false;
    this.scene.add(this.routeLine);

    // Proximity link line (self -> targeted/nearby doctor)
    const linkGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const linkMat = new THREE.LineDashedMaterial({
      color: '#ffde00',
      dashSize: 8,
      gapSize: 5,
      transparent: true,
      opacity: 0.8,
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

  syncUnits(descriptors: MapUnitDescriptor[], nowSec: number) {
    if (this.disposed) return;
    const activeIds = new Set(descriptors.map((d) => d.id));

    // Remove stale units no longer in top-8 viewport set
    for (const [id, u] of this.units) {
      if (!activeIds.has(id)) {
        u.actor?.mixer.stopAllAction();
        u.pedestal.geometry.dispose();
        u.pedestal.material.dispose();
        this.scene.remove(u.anchor);
        this.units.delete(id);
      }
    }

    for (const desc of descriptors) {
      let unit = this.units.get(desc.id);
      if (!unit) {
        const anchor = new THREE.Group();
        const tilt = new THREE.Group();
        // Classic Arknights isometric 2.5D tilt so both feet pedestal and character read clearly
        tilt.rotation.x = 0.36;
        const yawGroup = new THREE.Group();
        const pedestal = makeUnitPedestal(desc.accentColor, desc.isSelf);
        tilt.add(pedestal);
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
          actor: null,
          currentYaw: desc.headingYaw,
          targetYaw: desc.headingYaw,
          currentMotion: desc.motion,
          celebrateUntil: 0,
          isSelf: desc.isSelf,
          loadToken: 0,
        };
        this.units.set(desc.id, unit);
      }

      // Update screen position + subtle south-over-north Z depth sort
      const [sx, sy] = this.toSceneXY(desc.screenX, desc.screenY);
      const zSort = (desc.screenY - this.height / 2) * 0.08 + (desc.isSelf ? 4 : 0);
      unit.anchor.position.set(sx, sy, zSort);
      unit.anchor.scale.setScalar(desc.scalePx);
      unit.targetYaw = desc.headingYaw;
      unit.pedestal.material.uniforms.tint.value.set(desc.accentColor);
      unit.pedestal.material.uniforms.boost.value =
        desc.selected || desc.isSelf || unit.celebrateUntil > nowSec ? 1.1 : 0.72;

      // Load or swap GLB if operator changed
      if (unit.glb !== desc.glb) {
        unit.glb = desc.glb;
        const token = ++unit.loadToken;
        const targetUnit = unit;
        instantiate(desc.glb)
          .then((inst) => {
            if (this.disposed || token !== targetUnit.loadToken || !this.units.has(targetUnit.id)) {
              return;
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
            if (this.displayMode === 'hologram') {
              this.applyDisplayMode(inst, 'hologram');
            }
          })
          .catch(() => {
            /* graceful silent fallback */
          });
      }

      // Sync motion (respecting celebration override window)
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
    scalePx = 13,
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
    this.waypoint.group.scale.setScalar(scalePx * 0.82);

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

  /** Fires a curved glowing 3D energy beam + traveling orb + impact shockwave across the map */
  fireBeam(
    fromScreen: { x: number; y: number },
    toScreen: { x: number; y: number },
    colorHex = '#ffde00',
    duration = 1.05,
  ) {
    const [fx, fy] = this.toSceneXY(fromScreen.x, fromScreen.y);
    const [tx, ty] = this.toSceneXY(toScreen.x, toScreen.y);
    const start = new THREE.Vector2(fx, fy + 26);
    const end = new THREE.Vector2(tx, ty + 26);
    const color = new THREE.Color(colorHex);

    const group = new THREE.Group();

    const pts: THREE.Vector3[] = [];
    const midX = (start.x + end.x) / 2;
    const dist = start.distanceTo(end);
    const arcH = Math.min(140, Math.max(45, dist * 0.32));
    const midY = (start.y + end.y) / 2 + arcH;
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const inv = 1 - u;
      const x = inv * inv * start.x + 2 * inv * u * midX + u * u * end.x;
      const y = inv * inv * start.y + 2 * inv * u * midY + u * u * end.y;
      pts.push(new THREE.Vector3(x, y, 40));
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    group.add(line);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(7, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(12, 12, 10),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }),
    );
    orb.add(halo);
    orb.position.set(start.x, start.y, 45);
    group.add(orb);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(6, 12, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
    );
    ring.position.set(tx, ty, 38);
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
      color,
    });
  }

  render(t: number) {
    if (this.disposed) return;

    this.hologramMat.uniforms.time.value = t;
    this.waypoint.ringMat.uniforms.time.value = t;
    this.waypoint.diamond.rotation.y = t * 2.2;
    this.waypoint.diamond.position.y = 1.65 + Math.sin(t * 4) * 0.25;

    for (const u of this.units.values()) {
      u.currentYaw = lerpAngle(u.currentYaw, u.targetYaw, 0.2);
      u.yawGroup.rotation.y = u.currentYaw;
      u.pedestal.material.uniforms.time.value = u.currentMotion === 'run' ? t * 2.8 : t;

      const a = u.actor;
      if (!a) continue;

      if (a.procedural) {
        // Lightweight procedural stride using operatorStage logic via mixer/bones
        const B = a.bones;
        const ph = t * Math.PI * 2 * 1.45;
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
          const q = new THREE.Quaternion().setFromAxisAngle(ax, angle);
          bone.quaternion.copy(bind.q).multiply(q);
        };
        rotBone(B.spine, 0.16);
        rotBone(B.thighL, -0.75 * s);
        rotBone(B.thighR, 0.75 * s);
        rotBone(B.shinL, 0.2 + 0.85 * Math.max(0, c));
        rotBone(B.shinR, 0.2 + 0.85 * Math.max(0, -c));
        rotBone(B.upper_armL, 0.55 * s);
        rotBone(B.upper_armR, -0.55 * s);
        if (B.hips) {
          const bindHips = a.bind.get(B.hips);
          if (bindHips) B.hips.position.y = bindHips.p.y + Math.abs(c) * 0.055 * a.size.y;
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

    // Update active 3D energy beams
    const nowSec = performance.now() / 1000;
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      const elapsed = nowSec - b.startTime;
      const p = elapsed / b.duration;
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

      const travel = Math.min(1, p / 0.62);
      const midX = (b.start.x + b.end.x) / 2;
      const dist = b.start.distanceTo(b.end);
      const arcH = Math.min(140, Math.max(45, dist * 0.32));
      const midY = (b.start.y + b.end.y) / 2 + arcH;
      const inv = 1 - travel;
      b.orb.position.set(
        inv * inv * b.start.x + 2 * inv * travel * midX + travel * travel * b.end.x,
        inv * inv * b.start.y + 2 * inv * travel * midY + travel * travel * b.end.y,
        45,
      );
      b.orb.visible = travel < 1;
      (b.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, 1 - p * 1.15);

      if (p > 0.58) {
        const imp = (p - 0.58) / 0.42;
        b.ring.scale.setScalar(1 + imp * 4.2);
        b.ring.material.opacity = (1 - imp) * 0.9;
      }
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
    }
    this.units.clear();
    this.routeLine.geometry.dispose();
    (this.routeLine.material as THREE.Material).dispose();
    this.linkLine.geometry.dispose();
    (this.linkLine.material as THREE.Material).dispose();
    this.hologramMat.dispose();
    this.renderer.dispose();
  }
}
