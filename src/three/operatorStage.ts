/**
 * PRTS Holographic 3D Operator Stage Engine
 *
 * Adapted and upgraded from arknights-character-console/roster/shared/stage.mjs (MIT)
 * with PRTS tactical sonar floor shader, lossless hologram projection toggle,
 * smooth camera orbit, and strict WebGL lifecycle cleanup.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getModelUrl } from '../data/consoleCatalog';
import type { StageDisplayMode, StageMotionMode } from '../types';

export { THREE };

// ---------------------------------------------------------------------------
// Skinned-mesh aware deep clone (adapted from Three.js SkeletonUtils.clone)
// ---------------------------------------------------------------------------
function parallelTraverse(
  a: THREE.Object3D,
  b: THREE.Object3D,
  cb: (a: THREE.Object3D, b: THREE.Object3D) => void,
) {
  cb(a, b);
  for (let i = 0; i < a.children.length; i++) {
    parallelTraverse(a.children[i], b.children[i], cb);
  }
}

export function cloneSkinnedScene(source: THREE.Object3D): THREE.Object3D {
  const sourceLookup = new Map<THREE.Object3D, THREE.Object3D>();
  const cloneLookup = new Map<THREE.Object3D, THREE.Object3D>();
  const copy = source.clone();
  parallelTraverse(source, copy, (a, b) => {
    sourceLookup.set(b, a);
    cloneLookup.set(a, b);
  });
  copy.traverse((node) => {
    if (!(node as THREE.SkinnedMesh).isSkinnedMesh) return;
    const skinned = node as THREE.SkinnedMesh;
    const src = sourceLookup.get(node) as THREE.SkinnedMesh | undefined;
    if (!src || !src.skeleton) return;
    const bones = src.skeleton.bones;
    skinned.skeleton = src.skeleton.clone();
    skinned.bindMatrix.copy(src.bindMatrix);
    skinned.skeleton.bones = bones.map((b) => cloneLookup.get(b) as THREE.Bone);
    skinned.bind(skinned.skeleton, skinned.bindMatrix);
  });
  return copy;
}

// ---------------------------------------------------------------------------
// GLB Loader with LRU cache (max 36 parsed GLTFs)
// ---------------------------------------------------------------------------
const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF>>();

export function loadModel(glbPath: string): Promise<GLTF> {
  const url = getModelUrl(glbPath);
  if (!gltfCache.has(url)) {
    const promise = loader.loadAsync(url).catch((err) => {
      gltfCache.delete(url);
      throw err;
    });
    gltfCache.set(url, promise);
  }
  const p = gltfCache.get(url)!;
  if (gltfCache.size > 36) {
    const first = gltfCache.keys().next().value;
    if (first && first !== url) gltfCache.delete(first);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Actor Instance & Rigged / Procedural Motion Solver
// ---------------------------------------------------------------------------
interface ArmFrame {
  joint: THREE.Bone;
  side: 'L' | 'R';
  name: string;
  dir: THREE.Vector3;
  rot: THREE.Quaternion;
}

export interface ActorInstance {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  clips: THREE.AnimationClip[];
  bones: Record<string, THREE.Bone>;
  bind: Map<THREE.Bone, { q: THREE.Quaternion; p: THREE.Vector3 }>;
  box: THREE.Box3;
  size: THREE.Vector3;
  center: THREE.Vector3;
  arms: ArmFrame[];
  mode: StageMotionMode;
  procedural: boolean;
  clip: THREE.AnimationClip | null;
  clipDuration: number;
  armAssist: boolean;
  legReach: number;
  baseYaw: number;
}

export interface ActorMotionInfo {
  run: string | null;
  rig: boolean;
  clips: string[];
}

const RUN_CLIPS = ['Run_InPlace', 'Run_In_Place', 'Jog_InPlace', 'Run', 'Run_Demo'];
const WALK_CLIPS = ['Walk_InPlace', 'Walk', 'Walk_Lite'];

function runClipOf(inst: ActorInstance): THREE.AnimationClip | null {
  for (const name of RUN_CLIPS) {
    const found = inst.clips.find((c) => c.name === name);
    if (found) return found;
  }
  if (inst.bones.thighL) return null;
  for (const name of WALK_CLIPS) {
    const found = inst.clips.find((c) => c.name === name);
    if (found) return found;
  }
  return null;
}

export function motionInfo(inst: ActorInstance): ActorMotionInfo {
  const runClip = runClipOf(inst);
  return {
    run: runClip
      ? `GLB 动画 ${runClip.name}${inst.armAssist ? ' + 摆臂补正' : ''}`
      : inst.bones.thighL
      ? '程序化跑步循环'
      : null,
    rig: !!inst.clips.find((c) => c.name === 'Rig_Test'),
    clips: inst.clips.map((c) => c.name),
  };
}

const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _x = new THREE.Vector3(1, 0, 0);

function rotateRigX(inst: ActorInstance, bone: THREE.Bone | undefined, angle: number) {
  if (!bone || !bone.parent) return;
  const rigInv = inst.root.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.parent.updateWorldMatrix(true, false);
  _p.copy(rigInv).multiply(bone.parent.getWorldQuaternion(new THREE.Quaternion()));
  _q.setFromAxisAngle(_x, angle);
  const bind = inst.bind.get(bone);
  if (!bind) return;
  bone.quaternion.copy(_p.clone().invert().multiply(_q).multiply(_p).multiply(bind.q));
}

function captureArms(inst: ActorInstance): ArmFrame[] {
  const B = inst.bones;
  const out: ArmFrame[] = [];
  inst.root.updateMatrixWorld(true);
  const rigInv = inst.root.getWorldQuaternion(new THREE.Quaternion()).invert();
  for (const side of ['L', 'R'] as const) {
    for (const [name, child] of [
      ['upper_arm', 'forearm'],
      ['forearm', 'hand'],
    ] as const) {
      const joint = B[name + side];
      const tip = B[child + side];
      if (!joint || !tip) continue;
      const dir = tip
        .getWorldPosition(new THREE.Vector3())
        .sub(joint.getWorldPosition(new THREE.Vector3()))
        .applyQuaternion(rigInv)
        .normalize();
      out.push({
        joint,
        side,
        name,
        dir,
        rot: rigInv.clone().multiply(joint.getWorldQuaternion(new THREE.Quaternion())),
      });
    }
  }
  return out;
}

function aimRig(inst: ActorInstance, f: ArmFrame, target: THREE.Vector3) {
  if (!f.joint.parent) return;
  const rigInv = inst.root.getWorldQuaternion(new THREE.Quaternion()).invert();
  f.joint.parent.updateWorldMatrix(true, false);
  const parent = rigInv.multiply(f.joint.parent.getWorldQuaternion(new THREE.Quaternion()));
  const desired = new THREE.Quaternion().setFromUnitVectors(f.dir, target).multiply(f.rot);
  f.joint.quaternion.copy(parent.invert().multiply(desired));
}

function swingArms(inst: ActorInstance, sL: number) {
  for (const f of inst.arms) {
    const out = Math.sign(f.dir.x) || (f.side === 'L' ? 1 : -1);
    const swing = 0.6 * sL * (f.side === 'L' ? 1 : -1);
    const upper = new THREE.Vector3(out * 0.32, -1, 0).normalize().applyAxisAngle(_x, swing);
    aimRig(inst, f, f.name === 'upper_arm' ? upper : upper.clone().applyAxisAngle(_x, -0.95));
  }
}

function thighForward(inst: ActorInstance): number {
  const a = inst.bones.thighL;
  const b = inst.bones.shinL;
  if (!a || !b) return 0;
  inst.root.updateMatrixWorld(true);
  const inv = inst.root.matrixWorld.clone().invert();
  const d = b
    .getWorldPosition(new THREE.Vector3())
    .applyMatrix4(inv)
    .sub(a.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv));
  return d.z / Math.max(d.length(), 1e-6);
}

function clipArmSwing(inst: ActorInstance): number {
  const h = inst.bones.handL || inst.bones.forearmL;
  const u = inst.bones.upper_armL;
  if (!h || !u) return 1;
  const zs: number[] = [];
  const fw: number[] = [];
  for (let k = 0; k < 12; k++) {
    inst.mixer.setTime((k / 12) * inst.clipDuration);
    inst.root.updateMatrixWorld(true);
    const inv = inst.root.matrixWorld.clone().invert();
    zs.push(
      h.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv).z -
        u.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv).z,
    );
    fw.push(Math.abs(thighForward(inst)));
  }
  inst.legReach = Math.max(...fw, 0.05);
  return (Math.max(...zs) - Math.min(...zs)) / Math.max(inst.box.getSize(new THREE.Vector3()).y, 0.01);
}

function proceduralRun(inst: ActorInstance, t: number) {
  const B = inst.bones;
  const ph = t * Math.PI * 2 * 1.45;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  for (const [b, v] of inst.bind) {
    b.quaternion.copy(v.q);
    b.position.copy(v.p);
  }
  rotateRigX(inst, B.spine, 0.18);
  for (const [side, sign] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const ls = s * sign;
    const lc = c * sign;
    rotateRigX(inst, B['thigh' + side], -0.8 * ls);
    rotateRigX(inst, B['shin' + side], 0.25 + 1.0 * Math.max(0, lc));
  }
  swingArms(inst, s);
  if (B.hips) {
    const bindHips = inst.bind.get(B.hips);
    if (bindHips) B.hips.position.y = bindHips.p.y + Math.abs(c) * 0.06 * inst.size.y;
  }
}

export function setMotion(inst: ActorInstance, mode: StageMotionMode) {
  inst.mixer.stopAllAction();
  for (const [b, v] of inst.bind) {
    b.quaternion.copy(v.q);
    b.position.copy(v.p);
  }
  const pick =
    mode === 'rig'
      ? inst.clips.find((c) => c.name === 'Rig_Test') || null
      : mode === 'run'
      ? runClipOf(inst)
      : null;
  const clip =
    pick ??
    (mode === 'run' && inst.bones.thighL
      ? null
      : inst.clips.find((c) => c.name === 'Idle') ?? inst.clips[0] ?? null);
  inst.mode = mode;
  inst.procedural = mode === 'run' && !pick;
  inst.clip = clip;
  inst.clipDuration = clip?.duration || 1;
  if (clip) inst.mixer.clipAction(clip).play();
  inst.armAssist =
    mode === 'run' &&
    !!pick &&
    inst.arms.length > 0 &&
    !!inst.bones.thighL &&
    clipArmSwing(inst) < 0.05;
}

export function instanceFromGLTF(g: GLTF): ActorInstance {
  const root = cloneSkinnedScene(g.scene);
  const mixer = new THREE.AnimationMixer(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const bones: Record<string, THREE.Bone> = {};
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
  });
  const bind = new Map(
    Object.values(bones).map((b) => [b, { q: b.quaternion.clone(), p: b.position.clone() }]),
  );
  const inst: ActorInstance = {
    root,
    mixer,
    clips: g.animations,
    bones,
    bind,
    box,
    size: box.getSize(new THREE.Vector3()),
    center: box.getCenter(new THREE.Vector3()),
    arms: [],
    mode: 'idle',
    procedural: false,
    clip: null,
    clipDuration: 1,
    armAssist: false,
    legReach: 0.1,
    baseYaw: 0,
  };
  inst.arms = captureArms(inst);
  setMotion(inst, 'idle');
  return inst;
}

export async function instantiate(glbPath: string): Promise<ActorInstance> {
  return instanceFromGLTF(await loadModel(glbPath));
}

// ---------------------------------------------------------------------------
// PRTS Hologram Shader Material & Tactical Radar Floor
// ---------------------------------------------------------------------------
function makeRadarFloor(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color('#00e5ff') },
      pulse: { value: 0 },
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
      uniform float pulse;

      void main() {
        float r = length(vPos);
        float angle = atan(vPos.y, vPos.x);

        // Concentric PRTS tactical rings
        float ring1 = smoothstep(0.055, 0.0, abs(r - 2.35)) * 0.85;
        float ring2 = smoothstep(0.032, 0.0, abs(r - 3.25)) * 0.45;
        float ring3 = smoothstep(0.025, 0.0, abs(r - 4.15)) * 0.28;

        // Rotating degree tick marks on outer ring
        float ticks = step(0.88, fract(angle * 36.0 / 6.283185 + time * 0.06))
                    * smoothstep(0.09, 0.0, abs(r - 3.65)) * 0.72;

        // Sweeping sonar radar wedge
        float sweepAngle = mod(angle + time * 1.35, 6.283185);
        float sonar = smoothstep(1.15, 0.0, sweepAngle) * smoothstep(4.2, 0.2, r) * 0.26;

        // Expanding pulse wave when celebrating interaction
        float waveR = fract(time * 0.9) * 4.5;
        float wave = pulse * smoothstep(0.22, 0.0, abs(r - waveR)) * (1.0 - waveR / 4.5) * 0.85;

        // Core soft pedestal glow
        float glow = exp(-r * r * 0.28) * (0.28 + pulse * 0.25);

        // Subtle crosshair axes
        float crossH = smoothstep(0.02, 0.0, abs(vPos.y)) * smoothstep(4.2, 1.2, abs(vPos.x)) * 0.16;
        float crossV = smoothstep(0.02, 0.0, abs(vPos.x)) * smoothstep(4.2, 1.2, abs(vPos.y)) * 0.16;

        float alpha = (ring1 + ring2 + ring3 + ticks + sonar + wave + glow + crossH + crossV)
                    * smoothstep(5.2, 3.3, r);
        vec3 col = mix(vec3(1.0), tint, 0.78);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  return mesh;
}

function makeHologramMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      time: { value: 0 },
      tint: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying float vWorldY;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldY = worldPos.y;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying float vWorldY;
      uniform float time;
      uniform vec3 tint;
      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.1);
        float scan = 0.55 + 0.45 * sin(vWorldY * 26.0 - time * 5.0);
        float band = smoothstep(0.92, 1.0, sin(vWorldY * 1.4 - time * 1.8));
        vec3 col = mix(tint * 0.55, vec3(0.95, 1.0, 1.0), fresnel * 0.8 + band * 0.45);
        float alpha = clamp(0.32 + fresnel * 0.62 + band * 0.2, 0.25, 0.95) * (0.78 + scan * 0.22);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// ModelStage — Production WebGL Stage with Orbit, Hologram & Clean Disposal
// ---------------------------------------------------------------------------
export class ModelStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
  floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  actors: ActorInstance[] = [];
  helpers: THREE.SkeletonHelper[] = [];
  orbit = { yaw: -0.35, pitch: 0.08, zoom: 1 };
  skeleton = false;
  displayMode: StageDisplayMode = 'standard';
  accentHex = '#00e5ff';

  private originalMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private hologramMat: THREE.ShaderMaterial;
  private jointGeo: THREE.SphereGeometry | null = null;
  private jointMat: THREE.MeshBasicMaterial | null = null;
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    { background = null, pixelRatio = Math.min(2, globalThis.devicePixelRatio || 1) }: { background?: string | null; pixelRatio?: number } = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: background === null,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(pixelRatio);

    this.scene = new THREE.Scene();
    if (background) {
      this.scene.background = new THREE.Color(background);
    } else {
      this.renderer.setClearColor(0x000000, 0);
    }

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 800);
    this.hemi = new THREE.HemisphereLight(0xfff8f0, 0x243044, 1.85);
    this.scene.add(this.hemi);

    this.key = new THREE.DirectionalLight(0xffffff, 2.35);
    this.key.position.set(-6, 10, 9);
    this.scene.add(this.key);

    this.rim = new THREE.DirectionalLight(0x00e5ff, 2.4);
    this.rim.position.set(8, 5, -9);
    this.scene.add(this.rim);

    this.fill = new THREE.DirectionalLight(0x7dd3fc, 0.65);
    this.fill.position.set(6, 3, 6);
    this.scene.add(this.fill);

    this.floor = makeRadarFloor();
    this.scene.add(this.floor);
    this.hologramMat = makeHologramMaterial(this.accentHex);
  }

  setRimColor(hex: string) {
    this.accentHex = hex || '#00e5ff';
    this.rim.color.set(this.accentHex);
    this.floor.material.uniforms.tint.value.set(this.accentHex);
    this.hologramMat.uniforms.tint.value.set(this.accentHex);
  }

  setPulse(value: number) {
    this.floor.material.uniforms.pulse.value = value;
  }

  setDisplayMode(mode: StageDisplayMode) {
    this.displayMode = mode;
    for (const actor of this.actors) {
      this.applyDisplayModeToActor(actor, mode);
    }
  }

  private applyDisplayModeToActor(actor: ActorInstance, mode: StageDisplayMode) {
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

  showSkeleton(on: boolean) {
    this.skeleton = on;
    for (const h of this.helpers) this.scene.remove(h);
    this.helpers = [];

    for (const a of this.actors) {
      a.root.traverse((o) => {
        for (const ch of [...o.children]) {
          if (ch.userData.joint) o.remove(ch);
        }
      });
    }

    if (on) {
      for (const a of this.actors) {
        const h = new THREE.SkeletonHelper(a.root);
        (h.material as THREE.LineBasicMaterial).color.set('#ffd400');
        (h.material as THREE.LineBasicMaterial).depthTest = false;
        (h.material as THREE.LineBasicMaterial).transparent = true;
        h.renderOrder = 9;
        this.scene.add(h);
        this.helpers.push(h);

        const pts: THREE.Bone[] = [];
        a.root.traverse((o) => {
          if ((o as THREE.Bone).isBone) pts.push(o as THREE.Bone);
        });
        if (!this.jointGeo) this.jointGeo = new THREE.SphereGeometry(0.06, 8, 6);
        if (!this.jointMat) {
          this.jointMat = new THREE.MeshBasicMaterial({
            color: '#00e5ff',
            depthTest: false,
            transparent: true,
          });
        }
        const scale = Math.max(a.size.y / 5, 0.2);
        for (const b of pts) {
          const m = new THREE.Mesh(this.jointGeo, this.jointMat);
          m.scale.setScalar(scale);
          m.renderOrder = 10;
          m.userData.joint = true;
          b.add(m);
        }
      }
    }
  }

  resize(w: number, h: number) {
    if (this.disposed || w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    const keepSkeleton = this.skeleton;
    if (this.skeleton) this.showSkeleton(false);
    this.skeleton = keepSkeleton;
    for (const h of this.helpers) this.scene.remove(h);
    this.helpers = [];
    for (const a of this.actors) {
      a.mixer.stopAllAction();
      this.scene.remove(a.root);
    }
    this.actors = [];
  }

  add(inst: ActorInstance, { x = 0, z = 0, yaw = 0, height = 5 } = {}): ActorInstance {
    const s = height / Math.max(inst.size.y, 0.01);
    inst.root.scale.setScalar(s);
    inst.root.position.set(x - inst.center.x * s, -inst.box.min.y * s, z - inst.center.z * s);
    inst.root.rotation.y = yaw;
    inst.baseYaw = yaw;
    this.scene.add(inst.root);
    this.actors.push(inst);
    if (this.displayMode === 'hologram') {
      this.applyDisplayModeToActor(inst, 'hologram');
    }
    if (this.skeleton) this.showSkeleton(true);
    return inst;
  }

  frame({
    target = new THREE.Vector3(0, 2.55, 0),
    distance = 16.5,
    yaw = this.orbit.yaw,
    pitch = this.orbit.pitch,
  } = {}) {
    const d = distance * this.orbit.zoom;
    this.camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * d,
      target.y + Math.sin(pitch) * d,
      target.z + Math.cos(yaw) * Math.cos(pitch) * d,
    );
    this.camera.lookAt(target);
  }

  render(t: number) {
    if (this.disposed) return;
    let running = false;
    for (const a of this.actors) {
      if (a.procedural) {
        proceduralRun(a, t);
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
        if (a.armAssist) {
          swingArms(a, Math.max(-1, Math.min(1, thighForward(a) / a.legReach)));
        }
      }
      running ||= a.mode === 'run';
    }
    this.floor.material.uniforms.time.value = running ? t * 2.8 : t;
    this.hologramMat.uniforms.time.value = t;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.hologramMat.dispose();
    this.jointGeo?.dispose();
    this.jointMat?.dispose();
    this.renderer.dispose();
  }
}
