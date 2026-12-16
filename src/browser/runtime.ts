import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { wrapCaptionText } from "../captions.js";
import type { JsonPatchOperation } from "../patch.js";
import {
  compositeOver,
  contrastRatio,
  formatContrast,
  minimumContrast,
  parseCssColor,
  type Rgb,
  type Rgba,
} from "../contrast.js";
import {
  SceneSchema,
  type Caption,
  type Entity,
  type Geometry,
  type Light,
  type Material as MaterialDef,
  type Overlay,
  type OverlayOrigin,
  type Scale,
  type Scene,
  type SceneInput,
  type Track,
  type TrackProperty,
  type Vec3,
} from "../schema.js";
import type {
  RuntimeCheckOptions,
  RuntimeProbe,
  RuntimeProbeCaption,
  RuntimeProbeContrast,
  RuntimeProbeEntity,
  RuntimeProbeOverlay,
  RuntimeProbeRect,
  RuntimeSafeArea,
} from "../probe.js";
import { sampleKeys } from "../shared/interpolate.js";

export interface RuntimeIssue {
  code: string;
  severity: "error" | "warning";
  path?: string;
  message: string;
  hint?: string;
  target?: string;
  time?: number;
  until?: number;
  suggestedPatch?: JsonPatchOperation[];
}

export interface MountOptions {
  fontUrl?: string;
  assetBaseUrl?: string;
  fit?: boolean;
}

export type CheckOptions = RuntimeCheckOptions;

export interface RuntimeInfo {
  three: string;
  width: number;
  height: number;
  webglVersion: string;
  renderer: string;
  vendor: string;
  maxTextureSize: number;
}

export interface RuntimeHandle {
  renderAt(time: number): void;
  check(options?: CheckOptions): RuntimeIssue[];
  probe(): RuntimeProbe;
  info(): RuntimeInfo;
  destroy(): void;
}

type KeyValue = number | Vec3;
type TrackMap = Map<string, Map<TrackProperty, Track>>;

interface MaterialTarget {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
}

interface ParticleState {
  geometry: THREE.BufferGeometry;
  material: THREE.PointsMaterial;
  basePositions: Float32Array;
  positions: Float32Array;
  area: Vec3;
  drift: Vec3;
  baseOpacity: number;
  hasOpacityTrack: boolean;
}

interface EntityRecord {
  entity: Entity;
  object: THREE.Object3D;
  opacity: number;
  hasOpacityTrack: boolean;
  materials: MaterialTarget[];
  particles?: ParticleState;
}

interface OverlayRecord {
  overlay: Overlay;
  index: number;
  wrapper: HTMLDivElement;
  inner: HTMLDivElement;
  baseFractions: [number, number];
  currentX: number;
  currentY: number;
  opacity: number;
}

interface CaptionRecord {
  caption: Caption;
  index: number;
  element: HTMLDivElement;
  words: HTMLSpanElement[];
  active: boolean;
}

interface MeasuredText {
  rect: RuntimeProbeRect;
  outside: boolean;
  clipped: boolean;
  contrast: RuntimeProbeContrast | null;
  color: string;
  fontSizePx: number;
  fontWeight: number;
  opacity: number;
}

const FONT_FAMILY = '"SceneProof Inter", sans-serif';
const FONT_STYLE_ID = "sp-font-face";
const BASE_STYLE_ID = "sp-base-style";

const ORIGIN_VALUES: Record<OverlayOrigin, [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  "bottom-left": [0, 1],
  bottom: [0.5, 1],
  "bottom-right": [1, 1],
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function px(value: number): string {
  return `${Math.round(value * 1000) / 1000}px`;
}

function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function asVec3(value: KeyValue | undefined, fallback: Vec3): Vec3 {
  if (Array.isArray(value)) {
    return [value[0] ?? fallback[0], value[1] ?? fallback[1], value[2] ?? fallback[2]];
  }
  return fallback;
}

function asNumber(value: KeyValue | undefined, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}

function asScale(value: KeyValue | undefined, fallback: Scale): Vec3 {
  if (typeof value === "number") return [value, value, value];
  if (Array.isArray(value)) return [value[0], value[1], value[2]];
  if (typeof fallback === "number") return [fallback, fallback, fallback];
  return [fallback[0], fallback[1], fallback[2]];
}

function buildTrackMap(tracks: Track[]): TrackMap {
  const map: TrackMap = new Map();
  for (const track of tracks) {
    let entry = map.get(track.target);
    if (!entry) {
      entry = new Map();
      map.set(track.target, entry);
    }
    entry.set(track.property, track);
  }
  return map;
}

function sampleTrack(
  tracks: TrackMap,
  target: string,
  property: TrackProperty,
  time: number,
): KeyValue | undefined {
  const track = tracks.get(target)?.get(property);
  if (!track) return undefined;
  return sampleKeys(track.keys as { t: number; value: KeyValue; ease?: Track["keys"][number]["ease"] }[], time);
}

function backgroundCss(scene: Scene): string {
  const background = scene.background;
  if (background.type === "solid") return background.color;
  const stops = background.stops
    .map((stop) => `${stop.color} ${(stop.at * 100).toFixed(3)}%`)
    .join(", ");
  if (background.type === "linear") {
    return `linear-gradient(${background.angle}deg, ${stops})`;
  }
  return `radial-gradient(${background.shape} at ${background.position[0]}% ${background.position[1]}%, ${stops})`;
}

function materialSide(side: MaterialDef["side"]): THREE.Side {
  if (side === "back") return THREE.BackSide;
  if (side === "double") return THREE.DoubleSide;
  return THREE.FrontSide;
}

function createMaterial(def: MaterialDef): THREE.MeshPhysicalMaterial {
  const transparent = def.transparent ?? (def.opacity < 1 || def.transmission > 0);
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(def.color),
    metalness: def.metalness,
    roughness: def.roughness,
    emissive: new THREE.Color(def.emissive),
    emissiveIntensity: def.emissiveIntensity,
    clearcoat: def.clearcoat,
    clearcoatRoughness: def.clearcoatRoughness,
    sheen: def.sheen,
    sheenRoughness: def.sheenRoughness,
    sheenColor: new THREE.Color(def.sheenColor),
    transmission: def.transmission,
    thickness: def.thickness,
    ior: def.ior,
    opacity: def.opacity,
    transparent,
    depthWrite: def.depthWrite,
    side: materialSide(def.side),
    flatShading: def.flatShading,
    wireframe: def.wireframe,
    envMapIntensity: def.envMapIntensity,
  });
}

function createGeometry(geometry: Geometry): THREE.BufferGeometry {
  switch (geometry.type) {
    case "sphere":
      return new THREE.SphereGeometry(geometry.radius, geometry.widthSegments, geometry.heightSegments);
    case "box": {
      const maxRadius = Math.min(geometry.width, geometry.height, geometry.depth) / 2;
      const radius = Math.min(geometry.radius, maxRadius);
      if (radius <= 0.00001) {
        return new THREE.BoxGeometry(geometry.width, geometry.height, geometry.depth);
      }
      return new RoundedBoxGeometry(geometry.width, geometry.height, geometry.depth, 4, radius);
    }
    case "cylinder":
      return new THREE.CylinderGeometry(
        geometry.radiusTop,
        geometry.radiusBottom,
        geometry.height,
        geometry.radialSegments,
        geometry.heightSegments,
        geometry.openEnded,
      );
    case "torus":
      return new THREE.TorusGeometry(
        geometry.radius,
        geometry.tube,
        geometry.radialSegments,
        geometry.tubularSegments,
        (geometry.arcDegrees * Math.PI) / 180,
      );
    case "plane":
      return new THREE.PlaneGeometry(geometry.width, geometry.height);
    case "circle":
      return new THREE.CircleGeometry(geometry.radius, geometry.segments);
    case "cone":
      return new THREE.ConeGeometry(
        geometry.radius,
        geometry.height,
        geometry.radialSegments,
        geometry.heightSegments,
        geometry.openEnded,
      );
    case "ring":
      return new THREE.RingGeometry(
        Math.min(geometry.innerRadius, geometry.outerRadius - 0.0001),
        geometry.outerRadius,
        geometry.thetaSegments,
        geometry.phiSegments,
      );
    case "capsule":
      return new THREE.CapsuleGeometry(
        geometry.radius,
        geometry.length,
        geometry.capSegments,
        geometry.radialSegments,
      );
  }
}

function applyShadowSettings(
  light: THREE.DirectionalLight | THREE.PointLight | THREE.SpotLight,
  castShadow: boolean,
  shadowMapSize: number,
  shadowBias: number,
  shadowNormalBias: number,
  shadowRadius: number,
): void {
  light.castShadow = castShadow;
  light.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  light.shadow.bias = shadowBias;
  light.shadow.normalBias = shadowNormalBias;
  light.shadow.radius = shadowRadius;
}

function addDefaultLights(scene: THREE.Scene): void {
  const hemisphere = new THREE.HemisphereLight("#bcd4ff", "#1a1626", 0.35);
  scene.add(hemisphere);

  const key = new THREE.DirectionalLight("#fff1e0", 2.6);
  key.position.set(4, 7, 5);
  key.target.position.set(0, 0.5, 0);
  applyShadowSettings(key, true, 2048, -0.0005, 0.02, 2);
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight("#38bdf8", 2.2);
  rim.position.set(-5, 3, -4);
  rim.target.position.set(0, 0.5, 0);
  scene.add(rim, rim.target);
}

function addLights(scene: THREE.Scene, lights: Light[] | undefined): void {
  if (lights === undefined) {
    addDefaultLights(scene);
    return;
  }
  for (const light of lights) {
    if (light.type === "ambient") {
      scene.add(new THREE.AmbientLight(light.color, light.intensity));
    } else if (light.type === "hemisphere") {
      scene.add(new THREE.HemisphereLight(light.skyColor, light.groundColor, light.intensity));
    } else if (light.type === "directional") {
      const l = new THREE.DirectionalLight(light.color, light.intensity);
      l.position.set(...light.position);
      l.target.position.set(...light.target);
      applyShadowSettings(
        l,
        light.castShadow,
        light.shadowMapSize,
        light.shadowBias,
        light.shadowNormalBias,
        light.shadowRadius,
      );
      scene.add(l, l.target);
    } else if (light.type === "point") {
      const l = new THREE.PointLight(light.color, light.intensity, light.distance, light.decay);
      l.position.set(...light.position);
      applyShadowSettings(
        l,
        light.castShadow,
        light.shadowMapSize,
        light.shadowBias,
        light.shadowNormalBias,
        light.shadowRadius,
      );
      scene.add(l);
    } else {
      const l = new THREE.SpotLight(
        light.color,
        light.intensity,
        light.distance,
        (light.angleDegrees * Math.PI) / 180,
        light.penumbra,
        light.decay,
      );
      l.position.set(...light.position);
      l.target.position.set(...light.target);
      applyShadowSettings(
        l,
        light.castShadow,
        light.shadowMapSize,
        light.shadowBias,
        light.shadowNormalBias,
        light.shadowRadius,
      );
      scene.add(l, l.target);
    }
  }
}

function ensureBaseStyles(): void {
  if (document.getElementById(BASE_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = BASE_STYLE_ID;
  style.textContent = ".sp-overlay-root{position:absolute;inset:0;overflow:hidden;pointer-events:none}.sp-overlay-wrap{position:absolute;width:0;height:0;pointer-events:none}.sp-overlay-inner{position:absolute;left:0;top:0;box-sizing:border-box;margin:0;white-space:pre-line;will-change:transform,opacity,filter}.sp-caption-root{position:absolute;inset:0;overflow:hidden;pointer-events:none}.sp-caption{position:absolute;left:50%;box-sizing:border-box;width:max-content;max-width:90%;white-space:pre-line;text-align:center;line-height:1.25;padding:0.18em 0.38em;border-radius:0.18em;text-shadow:0 2px 6px rgba(0,0,0,0.72);transform:translateX(-50%);will-change:opacity}.sp-caption-bottom{bottom:7%}.sp-caption-top{top:6%}.sp-caption-center{top:50%;transform:translate(-50%,-50%)}.sp-caption-bold-pop{font-weight:800;letter-spacing:0.02em}.sp-caption-boxed{background-color:#000000;padding:0.24em 0.5em}.sp-caption-karaoke .sp-caption-word{opacity:0.78}.sp-caption-karaoke .sp-caption-word.sp-word-active{opacity:1;color:#ffd166}";
  document.head.appendChild(style);
}

async function ensureFont(fontUrl: string | undefined): Promise<void> {
  if (!fontUrl) return;
  if (!document.getElementById(FONT_STYLE_ID)) {
    const style = document.createElement("style");
    style.id = FONT_STYLE_ID;
    style.textContent = `@font-face{font-family:"SceneProof Inter";src:url("${fontUrl}") format("woff2");font-weight:100 900;font-style:normal;font-display:block;}`;
    document.head.appendChild(style);
  }
  try {
    await document.fonts.load('600 64px "SceneProof Inter"', "SceneProof");
    await document.fonts.ready;
  } catch {
    throw new Error("Failed to load the SceneProof Inter font");
  }
  if (!document.fonts.check('600 64px "SceneProof Inter"')) {
    throw new Error("The SceneProof Inter font did not become available");
  }
}

function assetUrl(base: string | undefined, src: string): string {
  const encoded = src
    .split("/")
    .filter((part) => part.length > 0)
    .map((part) => encodeURIComponent(part))
    .join("/");
  if (!base) return encoded;
  return `${base.replace(/\/?$/, "/")}${encoded}`;
}

function createParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.85)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export async function mount(
  container: HTMLElement | string,
  input: SceneInput,
  options: MountOptions = {},
): Promise<RuntimeHandle> {
  const host = typeof container === "string" ? document.querySelector<HTMLElement>(container) : container;
  if (!host) throw new Error("SceneProof mount container not found");
  const scene = SceneSchema.parse(input);

  await ensureFont(options.fontUrl);
  ensureBaseStyles();

  const { width, height } = scene.canvas;
  const designUnit = height / 1080;

  const stage = document.createElement("div");
  stage.style.position = "relative";
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  stage.style.overflow = "hidden";
  stage.style.background = backgroundCss(scene);
  stage.style.flex = "0 0 auto";

  let viewport: HTMLDivElement | undefined;
  const fit = (): void => {
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    stage.style.transform = `scale(${scale})`;
  };
  if (options.fit) {
    viewport = document.createElement("div");
    viewport.style.position = "absolute";
    viewport.style.inset = "0";
    viewport.style.display = "flex";
    viewport.style.alignItems = "center";
    viewport.style.justifyContent = "center";
    viewport.style.overflow = "hidden";
    viewport.appendChild(stage);
    host.appendChild(viewport);
    window.addEventListener("resize", fit);
    fit();
  } else {
    host.appendChild(stage);
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
  } catch (error) {
    stage.remove();
    throw new Error(
      `WebGL2 is not available: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = scene.look.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.position = "absolute";
  renderer.domElement.style.inset = "0";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.style.zIndex = "0";
  stage.insertBefore(renderer.domElement, stage.firstChild);

  const threeScene = new THREE.Scene();
  if (scene.environment === "studio") {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envTexture = pmrem.fromScene(room, 0.04).texture;
    threeScene.environment = envTexture;
    threeScene.environmentIntensity = scene.look.environmentIntensity;
    pmrem.dispose();
  }
  if (scene.fog) {
    threeScene.fog = new THREE.Fog(scene.fog.color, scene.fog.near, scene.fog.far);
  }
  addLights(threeScene, scene.lights);

  if (scene.look.vignette > 0) {
    const vignette = document.createElement("div");
    vignette.style.position = "absolute";
    vignette.style.inset = "0";
    vignette.style.pointerEvents = "none";
    vignette.style.zIndex = "1";
    vignette.style.background =
      "radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,0.78) 100%)";
    vignette.style.opacity = String(scene.look.vignette);
    stage.appendChild(vignette);
  }

  const camera = new THREE.PerspectiveCamera(
    scene.camera.fov,
    width / height,
    scene.camera.near,
    scene.camera.far,
  );
  threeScene.add(camera);

  const root = new THREE.Group();
  threeScene.add(root);

  const tracks = buildTrackMap(scene.tracks);
  const entityRecords = new Map<string, EntityRecord>();
  const entityOrder: EntityRecord[] = [];
  const loads: Promise<void>[] = [];

  for (const entity of scene.entities) {
    let object: THREE.Object3D;
    const hasOpacityTrack = tracks.get(entity.id)?.has("opacity") ?? false;
    const materials: MaterialTarget[] = [];
    let particles: ParticleState | undefined;

    if (entity.type === "group") {
      object = new THREE.Group();
    } else if (entity.type === "mesh") {
      const materialDef = scene.materials[entity.material];
      if (!materialDef) throw new Error(`Material "${entity.material}" is not defined`);
      const material = createMaterial(materialDef);
      const mesh = new THREE.Mesh(createGeometry(entity.geometry), material);
      mesh.castShadow = entity.castShadow;
      mesh.receiveShadow = entity.receiveShadow;
      object = mesh;
      materials.push({
        material,
        baseOpacity: material.opacity,
        baseTransparent: material.transparent,
        baseDepthWrite: material.depthWrite,
      });
    } else if (entity.type === "model") {
      const group = new THREE.Group();
      object = group;
      const url = assetUrl(options.assetBaseUrl, entity.src);
      loads.push(
        (async () => {
          const loader = new GLTFLoader();
          let gltf: Awaited<ReturnType<GLTFLoader["loadAsync"]>>;
          try {
            gltf = await loader.loadAsync(url);
          } catch (error) {
            throw new Error(
              `Failed to load model "${entity.src}": ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          gltf.scene.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = entity.castShadow;
            mesh.receiveShadow = entity.receiveShadow;
            const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const cloned = source.map((material) => material.clone());
            mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0]!;
            for (const material of cloned) {
              materials.push({
                material,
                baseOpacity: material.opacity,
                baseTransparent: material.transparent,
                baseDepthWrite: material.depthWrite,
              });
            }
          });
          group.add(gltf.scene);
        })(),
      );
    } else {
      const random = mulberry32(entity.seed);
      const positions = new Float32Array(entity.count * 3);
      const basePositions = new Float32Array(entity.count * 3);
      for (let i = 0; i < entity.count; i++) {
        const x = (random() - 0.5) * entity.area[0];
        const y = (random() - 0.5) * entity.area[1];
        const z = (random() - 0.5) * entity.area[2];
        basePositions[i * 3] = x;
        basePositions[i * 3 + 1] = y;
        basePositions[i * 3 + 2] = z;
        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.computeBoundingSphere();
      const material = new THREE.PointsMaterial({
        color: new THREE.Color(entity.color),
        size: entity.size,
        map: createParticleTexture(),
        transparent: true,
        opacity: entity.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      object = points;
      particles = {
        geometry,
        material,
        basePositions,
        positions,
        area: entity.area,
        drift: entity.drift,
        baseOpacity: entity.opacity,
        hasOpacityTrack,
      };
    }

    root.add(object);
    const record: EntityRecord = {
      entity,
      object,
      opacity: entity.type === "group" ? 1 : entity.opacity ?? 1,
      hasOpacityTrack,
      materials,
      ...(particles ? { particles } : {}),
    };
    entityRecords.set(entity.id, record);
    entityOrder.push(record);
  }

  for (const record of entityOrder) {
    if (record.entity.parent !== undefined) {
      const parent = entityRecords.get(record.entity.parent);
      if (parent) parent.object.add(record.object);
    }
  }

  const overlayRoot = document.createElement("div");
  overlayRoot.className = "sp-overlay-root";
  overlayRoot.style.zIndex = "2";
  stage.appendChild(overlayRoot);

  const overlayRecords: OverlayRecord[] = scene.overlays.map((overlay, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "sp-overlay-wrap";
    wrapper.dataset.overlayId = overlay.id;
    const inner = document.createElement("div");
    inner.className = "sp-overlay-inner";
    inner.dataset.overlayId = overlay.id;
    inner.textContent = overlay.text;
    inner.style.fontFamily = FONT_FAMILY;
    inner.style.fontSize = px(overlay.fontSize * designUnit);
    inner.style.fontWeight = String(overlay.fontWeight);
    inner.style.letterSpacing = px(overlay.letterSpacing * designUnit);
    inner.style.lineHeight = String(overlay.lineHeight);
    inner.style.color = overlay.color;
    inner.style.textAlign = overlay.textAlign;
    inner.style.textTransform = overlay.textTransform;
    inner.style.fontStyle = overlay.fontStyle;
    inner.style.width = "max-content";
    if (overlay.maxWidth !== undefined) {
      inner.style.maxWidth = px(overlay.maxWidth * designUnit);
    }
    const origin = ORIGIN_VALUES[overlay.origin];
    inner.style.transformOrigin = `${origin[0] * 100}% ${origin[1] * 100}%`;
    if (overlay.background) {
      inner.style.backgroundColor = overlay.background.color;
      inner.style.padding = `${px(overlay.background.paddingY * designUnit)} ${px(overlay.background.paddingX * designUnit)}`;
      inner.style.borderRadius = px(overlay.background.radius * designUnit);
      if (overlay.background.borderWidth > 0) {
        inner.style.border = `${px(overlay.background.borderWidth * designUnit)} solid ${overlay.background.borderColor ?? "#ffffff"}`;
      }
    }
    if (overlay.shadow) {
      inner.style.textShadow = `${px(overlay.shadow.x * designUnit)} ${px(overlay.shadow.y * designUnit)} ${px(overlay.shadow.blur * designUnit)} ${overlay.shadow.color}`;
    }
    wrapper.appendChild(inner);
    overlayRoot.appendChild(wrapper);
    return {
      overlay,
      index,
      wrapper,
      inner,
      baseFractions: [overlay.x, overlay.y],
      currentX: overlay.x,
      currentY: overlay.y,
      opacity: overlay.opacity,
    };
  });

  const captionRoot = document.createElement("div");
  captionRoot.className = "sp-caption-root";
  captionRoot.style.zIndex = "3";
  stage.appendChild(captionRoot);

  const captionRecords: CaptionRecord[] = scene.captions.map((caption, index) => {
    const element = document.createElement("div");
    element.className = `sp-caption sp-caption-${caption.position} sp-caption-${caption.style}`;
    element.dataset.captionId = caption.id;
    element.style.fontFamily = FONT_FAMILY;
    element.style.fontSize = px(caption.fontSize * designUnit);
    element.style.color = caption.color;
    if (caption.background !== undefined) element.style.backgroundColor = caption.background;
    if (caption.style === "bold-pop") element.style.textTransform = "uppercase";
    const words: HTMLSpanElement[] = [];
    if (caption.style === "karaoke" && caption.words && caption.words.length > 0) {
      caption.words.forEach((word, wordIndex) => {
        const span = document.createElement("span");
        span.className = "sp-caption-word";
        span.textContent = word.text;
        element.appendChild(span);
        if (wordIndex < caption.words!.length - 1) element.appendChild(document.createTextNode(" "));
        words.push(span);
      });
    } else {
      element.textContent = wrapCaptionText(caption.text, caption.maxCharsPerLine).join("\n");
    }
    element.style.display = "none";
    captionRoot.appendChild(element);
    return { caption, index, element, words, active: false };
  });

  await Promise.all(loads);

  const applyOpacity = (
    materials: MaterialTarget[],
    entityOpacity: number,
    hasOpacityTrack: boolean,
  ): void => {
    const effective = clamp01(entityOpacity);
    for (const target of materials) {
      const opacity = target.baseOpacity * effective;
      target.material.opacity = opacity;
      target.material.transparent =
        target.baseTransparent || target.baseOpacity < 1 || hasOpacityTrack || effective < 1;
      target.material.depthWrite = target.baseDepthWrite && opacity > 0.001;
    }
  };

  const applyParticles = (state: ParticleState, entityOpacity: number, time: number): void => {
    const opacity = clamp01(entityOpacity) * state.baseOpacity;
    state.material.opacity = opacity;
    if (state.drift[1] === 0 && state.drift[0] === 0 && state.drift[2] === 0) return;
    const [ax, ay, az] = state.area;
    for (let i = 0; i < state.basePositions.length; i += 3) {
      const bx = state.basePositions[i]! + state.drift[0] * time;
      const by = state.basePositions[i + 1]! + state.drift[1] * time;
      const bz = state.basePositions[i + 2]! + state.drift[2] * time;
      state.positions[i] = ((((bx + ax / 2) % ax) + ax) % ax) - ax / 2;
      state.positions[i + 1] = ((((by + ay / 2) % ay) + ay) % ay) - ay / 2;
      state.positions[i + 2] = ((((bz + az / 2) % az) + az) % az) - az / 2;
    }
    state.geometry.attributes.position!.needsUpdate = true;
  };

  let currentTime = 0;

  const backgroundBaseRgb = (): Rgb => {
    const background = scene.background;
    if (background.type === "solid") {
      const parsed = parseCssColor(background.color);
      return parsed ? { r: parsed.r, g: parsed.g, b: parsed.b } : { r: 0, g: 0, b: 0 };
    }
    const stops = background.stops
      .map((stop) => parseCssColor(stop.color))
      .filter((color): color is Rgba => color !== null);
    if (stops.length === 0) return { r: 0, g: 0, b: 0 };
    const total = stops.reduce(
      (acc, stop) => ({ r: acc.r + stop.r, g: acc.g + stop.g, b: acc.b + stop.b }),
      { r: 0, g: 0, b: 0 },
    );
    return { r: total.r / stops.length, g: total.g / stops.length, b: total.b / stops.length };
  };

  const backgroundAt = (nx: number, ny: number): Rgb => {
    const background = scene.background;
    if (background.type === "solid") {
      const parsed = parseCssColor(background.color);
      return parsed ? { r: parsed.r, g: parsed.g, b: parsed.b } : { r: 0, g: 0, b: 0 };
    }
    const stops = background.stops
      .map((stop) => ({ at: stop.at, color: parseCssColor(stop.color) }))
      .filter((stop): stop is { at: number; color: Rgba } => stop.color !== null)
      .sort((a, b) => a.at - b.at);
    if (stops.length === 0) return { r: 0, g: 0, b: 0 };
    let t = 0;
    if (background.type === "linear") {
      const angle = (background.angle * Math.PI) / 180;
      const dx = Math.sin(angle);
      const dy = -Math.cos(angle);
      const span = Math.abs(width * dx) + Math.abs(height * dy);
      t = span > 0 ? 0.5 + (((nx - 0.5) * width * dx + (ny - 0.5) * height * dy) / span) : 0.5;
    } else if (background.shape === "circle") {
      const cx = (background.position[0] / 100) * width;
      const cy = (background.position[1] / 100) * height;
      const x = nx * width;
      const y = ny * height;
      const radius = Math.max(
        Math.hypot(cx, cy),
        Math.hypot(width - cx, cy),
        Math.hypot(cx, height - cy),
        Math.hypot(width - cx, height - cy),
      );
      t = radius > 0 ? Math.hypot(x - cx, y - cy) / radius : 0;
    } else {
      const cx = background.position[0] / 100;
      const cy = background.position[1] / 100;
      const k = Math.max(
        Math.hypot(cx, cy),
        Math.hypot(1 - cx, cy),
        Math.hypot(cx, 1 - cy),
        Math.hypot(1 - cx, 1 - cy),
      );
      t = k > 0 ? Math.hypot(nx - cx, ny - cy) / k : 0;
    }
    const clamped = Math.min(1, Math.max(0, t));
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    if (clamped <= first.at) return { r: first.color.r, g: first.color.g, b: first.color.b };
    if (clamped >= last.at) return { r: last.color.r, g: last.color.g, b: last.color.b };
    for (let i = 1; i < stops.length; i++) {
      const right = stops[i]!;
      const left = stops[i - 1]!;
      if (clamped <= right.at) {
        const span = right.at - left.at;
        const f = span > 0 ? (clamped - left.at) / span : 0;
        return {
          r: left.color.r + (right.color.r - left.color.r) * f,
          g: left.color.g + (right.color.g - left.color.g) * f,
          b: left.color.b + (right.color.b - left.color.b) * f,
        };
      }
    }
    return { r: last.color.r, g: last.color.g, b: last.color.b };
  };

  const sampleBackdrop = (x: number, y: number): Rgb => {
    const gl = renderer.getContext();
    const px = Math.min(width - 1, Math.max(0, Math.floor(x)));
    const py = Math.min(height - 1, Math.max(0, Math.floor(y)));
    const pixel = new Uint8Array(4);
    gl.readPixels(px, height - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const alpha = (pixel[3] ?? 0) / 255;
    const nx = px / width;
    const ny = py / height;
    const base = compositeOver(
      { r: pixel[0] ?? 0, g: pixel[1] ?? 0, b: pixel[2] ?? 0, a: alpha },
      backgroundAt(nx, ny),
    );
    if (scene.look.vignette <= 0) return base;
    const distance = Math.min(1, Math.hypot((nx - 0.5) * 2, (ny - 0.5) * 2));
    const falloff = clamp01((distance - 0.42) / (1 - 0.42));
    return compositeOver(
      { r: 0, g: 0, b: 0, a: scene.look.vignette * falloff * 0.78 },
      base,
    );
  };

  const round4 = (value: number): number => Math.round(value * 10000) / 10000;
  const round2 = (value: number): number => Math.round(value * 100) / 100;

  const measureElement = (element: HTMLElement, withContrast: boolean): MeasuredText | null => {
    const stageRect = stage.getBoundingClientRect();
    const scaleX = stageRect.width > 0 ? width / stageRect.width : 1;
    const scaleY = stageRect.height > 0 ? height / stageRect.height : 1;
    const tolerance = 1;
    const domRect = element.getBoundingClientRect();
    if (domRect.width <= 0 || domRect.height <= 0) return null;
    const left = (domRect.left - stageRect.left) * scaleX;
    const top = (domRect.top - stageRect.top) * scaleY;
    const right = (domRect.right - stageRect.left) * scaleX;
    const bottom = (domRect.bottom - stageRect.top) * scaleY;
    const rect: RuntimeProbeRect = { left, top, right, bottom, width: right - left, height: bottom - top };
    const outside = left < -tolerance || top < -tolerance || right > width + tolerance || bottom > height + tolerance;
    const style = getComputedStyle(element);
    const fontSizePx = Number.parseFloat(style.fontSize) || 16;
    const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
    const opacityRaw = Number(style.opacity);
    const opacity = Number.isFinite(opacityRaw) ? clamp01(opacityRaw) : 1;
    const colorText = style.color || "#ffffff";
    const textColor = parseCssColor(colorText);
    const backgroundText = style.backgroundColor || "rgba(0, 0, 0, 0)";
    const backgroundColor = parseCssColor(backgroundText);
    const overflowTolerance = Math.max(2, fontSizePx * 0.05);
    const overflowX = style.overflowX !== "visible" && style.overflowX !== "";
    const overflowY = style.overflowY !== "visible" && style.overflowY !== "";
    const horizontalOverflow = element.scrollWidth > element.clientWidth + overflowTolerance;
    const verticalOverflow = element.scrollHeight > element.clientHeight + overflowTolerance;
    const maxWidthBox = style.maxWidth !== "none" && style.maxWidth !== "";
    const clipped =
      element.clientWidth > 0 &&
      ((horizontalOverflow && (overflowX || maxWidthBox)) || (verticalOverflow && overflowY));

    let contrast: RuntimeProbeContrast | null = null;
    if (withContrast && textColor) {
      let worstRatio = Number.POSITIVE_INFINITY;
      let worstBackground: Rgb | null = null;
      const fractions = [0.12, 0.5, 0.88];
      for (const fy of fractions) {
        for (const fx of fractions) {
          const x = left + rect.width * fx;
          const y = top + rect.height * fy;
          const backdrop = sampleBackdrop(x, y);
          const surface =
            backgroundColor && backgroundColor.a > 0 ? compositeOver(backgroundColor, backdrop) : backdrop;
          const foreground = compositeOver({ ...textColor, a: textColor.a * opacity }, surface);
          const ratio = contrastRatio(foreground, surface);
          if (ratio < worstRatio) {
            worstRatio = ratio;
            worstBackground = surface;
          }
        }
      }
      const threshold = minimumContrast(fontSizePx, fontWeight);
      const background = worstBackground ?? backgroundBaseRgb();
      contrast = {
        ratio: round2(worstRatio),
        threshold,
        ok: worstRatio + 1e-6 >= threshold,
        foreground: colorText,
        background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
      };
    }

    return { rect, outside, clipped, contrast, color: colorText, fontSizePx, fontWeight, opacity };
  };

  const measureTargets = (withContrast: boolean): {
    overlays: (MeasuredText | null)[];
    captions: (MeasuredText | null)[];
  } => {
    const overlays = overlayRecords.map((record) =>
      record.opacity <= 0.05 ? null : measureElement(record.inner, withContrast),
    );
    const captions = captionRecords.map((record) =>
      record.active ? measureElement(record.element, withContrast) : null,
    );
    return { overlays, captions };
  };

  const cameraFrustum = (): THREE.Frustum => {
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  };

  const overlayMovePatch = (
    record: OverlayRecord,
    deltaXPx: number,
    deltaYPx: number,
  ): JsonPatchOperation[] => {
    const patch: JsonPatchOperation[] = [];
    const overlayTracks = tracks.get(record.overlay.id);
    const nextX = round4(Math.min(1, Math.max(0, record.currentX + deltaXPx / width)));
    const nextY = round4(Math.min(1, Math.max(0, record.currentY + deltaYPx / height)));
    if (Math.abs(nextX - record.currentX) > 1e-4) {
      if (overlayTracks?.has("x")) return [];
      patch.push({ op: "replace", path: `/overlays/${record.index}/x`, value: nextX });
    }
    if (Math.abs(nextY - record.currentY) > 1e-4) {
      if (overlayTracks?.has("y")) return [];
      patch.push({ op: "replace", path: `/overlays/${record.index}/y`, value: nextY });
    }
    return patch;
  };

  const entityScreenRect = (record: EntityRecord, box: THREE.Box3, corner: THREE.Vector3): RuntimeProbeRect | null => {
    box.setFromObject(record.object);
    if (box.isEmpty()) return null;
    const { min, max } = box;
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          corner.set(x, y, z).project(camera);
          const sx = (corner.x * 0.5 + 0.5) * width;
          const sy = (1 - (corner.y * 0.5 + 0.5)) * height;
          left = Math.min(left, sx);
          top = Math.min(top, sy);
          right = Math.max(right, sx);
          bottom = Math.max(bottom, sy);
        }
      }
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };

  const renderAt = (time: number): void => {
    const t = Math.min(scene.duration, Math.max(0, time));
    currentTime = t;

    const cameraPosition = asVec3(
      sampleTrack(tracks, "camera", "position", t),
      scene.camera.position,
    );
    const cameraTarget = asVec3(sampleTrack(tracks, "camera", "target", t), scene.camera.target);
    camera.fov = asNumber(sampleTrack(tracks, "camera", "fov", t), scene.camera.fov);
    camera.position.set(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
    camera.lookAt(cameraTarget[0], cameraTarget[1], cameraTarget[2]);
    camera.updateProjectionMatrix();

    for (const record of entityOrder) {
      const entity = record.entity;
      const position = asVec3(
        sampleTrack(tracks, entity.id, "position", t),
        entity.position,
      );
      const rotation = asVec3(
        sampleTrack(tracks, entity.id, "rotation", t),
        entity.rotation,
      );
      const scale = asScale(
        sampleTrack(tracks, entity.id, "scale", t),
        entity.scale,
      );
      record.object.position.set(position[0], position[1], position[2]);
      record.object.rotation.set(
        (rotation[0] * Math.PI) / 180,
        (rotation[1] * Math.PI) / 180,
        (rotation[2] * Math.PI) / 180,
      );
      record.object.scale.set(scale[0], scale[1], scale[2]);

      if (entity.type === "group") continue;

      const opacity = clamp01(
        asNumber(sampleTrack(tracks, entity.id, "opacity", t), entity.opacity),
      );
      record.opacity = opacity;
      record.object.visible = entity.visible && opacity > 0.0001;

      if (entity.type === "mesh" || entity.type === "model") {
        applyOpacity(record.materials, opacity, record.hasOpacityTrack);
        if (entity.type === "mesh") {
          const mesh = record.object as THREE.Mesh;
          mesh.castShadow = entity.castShadow && opacity > 0.05;
          mesh.receiveShadow = entity.receiveShadow;
        }
      } else if (record.particles) {
        applyParticles(record.particles, opacity, t);
      }
    }

    for (const record of overlayRecords) {
      const overlay = record.overlay;
      const x = asNumber(sampleTrack(tracks, overlay.id, "x", t), record.baseFractions[0]);
      const y = asNumber(sampleTrack(tracks, overlay.id, "y", t), record.baseFractions[1]);
      const opacity = clamp01(asNumber(sampleTrack(tracks, overlay.id, "opacity", t), overlay.opacity));
      const scale = Math.max(0, asNumber(sampleTrack(tracks, overlay.id, "scale", t), overlay.scale));
      const blur = Math.max(0, asNumber(sampleTrack(tracks, overlay.id, "blur", t), overlay.blur));
      const origin = ORIGIN_VALUES[overlay.origin];
      record.opacity = opacity;
      record.currentX = x;
      record.currentY = y;
      record.wrapper.style.left = `${x * 100}%`;
      record.wrapper.style.top = `${y * 100}%`;
      record.inner.style.transform = `translate(${-origin[0] * 100}%, ${-origin[1] * 100}%) scale(${scale})`;
      record.inner.style.opacity = String(opacity);
      record.inner.style.filter = blur > 0.001 ? `blur(${px(blur * designUnit)})` : "none";
    }

    for (const record of captionRecords) {
      const caption = record.caption;
      const active = t >= caption.start && t < caption.end;
      record.active = active;
      record.element.style.display = active ? "block" : "none";
      record.element.style.opacity = active ? "1" : "0";
      if (record.words.length > 0 && caption.words) {
        for (let i = 0; i < record.words.length; i++) {
          const word = caption.words[i]!;
          const current = active && t >= word.start && t < word.end;
          record.words[i]!.classList.toggle("sp-word-active", current);
        }
      }
    }

    threeScene.updateMatrixWorld(true);
    renderer.render(threeScene, camera);
  };

  const check = (checkOptions: CheckOptions = {}): RuntimeIssue[] => {
    const issues: RuntimeIssue[] = [];
    const safeMargin = checkOptions.safeMargin ?? 0.05;
    const overlapThreshold = checkOptions.overlapThreshold ?? 0.15;
    const time = currentTime;
    const margins = checkOptions.safeArea
      ? {
          left: width * checkOptions.safeArea.left,
          right: width * checkOptions.safeArea.right,
          top: height * checkOptions.safeArea.top,
          bottom: height * checkOptions.safeArea.bottom,
        }
      : {
          left: width * safeMargin,
          right: width * safeMargin,
          top: height * safeMargin,
          bottom: height * safeMargin,
        };
    const tolerance = 1;
    const measurements = measureTargets(true);

    interface Rect extends RuntimeProbeRect {
      id: string;
      outside: boolean;
    }
    const rects: Rect[] = [];

    for (const record of overlayRecords) {
      const measured = measurements.overlays[record.index];
      if (!measured) continue;
      const id = record.overlay.id;
      const rect: Rect = { id, ...measured.rect, outside: measured.outside };
      rects.push(rect);

      if (measured.outside) {
        let dx = 0;
        let dy = 0;
        if (rect.left < -tolerance) dx = -tolerance - rect.left;
        else if (rect.right > width + tolerance) dx = width + tolerance - rect.right;
        if (rect.top < -tolerance) dy = -tolerance - rect.top;
        else if (rect.bottom > height + tolerance) dy = height + tolerance - rect.bottom;
        const suggestedPatch = overlayMovePatch(record, dx, dy);
        issues.push({
          code: "overlay-offscreen",
          severity: "warning",
          target: id,
          message: `Overlay "${id}" extends outside the ${width}x${height} canvas`,
          hint: "Move it inward with x/y (or adjust its x/y track), or reduce fontSize/scale so the whole overlay stays in frame.",
          ...(suggestedPatch.length > 0 ? { suggestedPatch } : {}),
          time,
          until: time,
        });
        continue;
      }
      if (
        rect.left < margins.left - tolerance ||
        rect.right > width - margins.right + tolerance ||
        rect.top < margins.top - tolerance ||
        rect.bottom > height - margins.bottom + tolerance
      ) {
        let dx = 0;
        let dy = 0;
        if (rect.left < margins.left - tolerance) dx = margins.left - tolerance - rect.left;
        else if (rect.right > width - margins.right + tolerance) dx = width - margins.right + tolerance - rect.right;
        if (rect.top < margins.top - tolerance) dy = margins.top - tolerance - rect.top;
        else if (rect.bottom > height - margins.bottom + tolerance) dy = height - margins.bottom + tolerance - rect.bottom;
        const suggestedPatch = overlayMovePatch(record, dx, dy);
        issues.push({
          code: "overlay-safe-area",
          severity: "warning",
          target: id,
          message: `Overlay "${id}" intrudes into the safe area (${Math.round(margins.left)}px left, ${Math.round(margins.right)}px right, ${Math.round(margins.top)}px top, ${Math.round(margins.bottom)}px bottom)`,
          hint: `Keep key text inside the safe area; move it inward by ${Math.round(Math.abs(dx))}px horizontally and ${Math.round(Math.abs(dy))}px vertically.`,
          ...(suggestedPatch.length > 0 ? { suggestedPatch } : {}),
          time,
          until: time,
        });
      }
      if (measured.clipped) {
        issues.push({
          code: "overlay-clipped",
          severity: "warning",
          target: id,
          message: `Overlay "${id}" text overflows its box and may be clipped`,
          hint: "Reduce fontSize or text length, or raise maxWidth so the text has room to wrap.",
          time,
          until: time,
        });
      }
      if (measured.contrast && !measured.contrast.ok && measured.opacity >= 0.9) {
        issues.push({
          code: "overlay-contrast",
          severity: "warning",
          target: id,
          message: `Overlay "${id}" text contrast ${formatContrast(measured.contrast.ratio)} is below the ${measured.contrast.threshold}:1 minimum on its rendered backdrop`,
          hint: "Use a darker overlay background, a lighter/darker text color, or move the text over a calmer part of the scene.",
          time,
          until: time,
        });
      }
    }

    for (const record of captionRecords) {
      const measured = measurements.captions[record.index];
      if (!record.active || !measured) continue;
      const id = record.caption.id;
      if (measured.outside) {
        issues.push({
          code: "caption-offscreen",
          severity: "warning",
          target: id,
          message: `Caption "${id}" extends outside the ${width}x${height} canvas`,
          hint: "Reduce caption fontSize or text length, or move it toward the center.",
          time,
          until: time,
        });
        continue;
      }
      if (
        measured.rect.left < margins.left - tolerance ||
        measured.rect.right > width - margins.right + tolerance ||
        measured.rect.top < margins.top - tolerance ||
        measured.rect.bottom > height - margins.bottom + tolerance
      ) {
        issues.push({
          code: "caption-safe-area",
          severity: "warning",
          target: id,
          message: `Caption "${id}" intrudes into the safe area`,
          hint: "Shorten or split the caption, reduce its fontSize, or choose a different position.",
          time,
          until: time,
        });
      }
      if (measured.clipped) {
        issues.push({
          code: "caption-clipped",
          severity: "warning",
          target: id,
          message: `Caption "${id}" text overflows its box and may be clipped`,
          hint: "Split the caption into shorter cues or reduce maxCharsPerLine/fontSize.",
          time,
          until: time,
        });
      }
      if (measured.contrast && !measured.contrast.ok) {
        issues.push({
          code: "caption-contrast",
          severity: "warning",
          target: id,
          message: `Caption "${id}" text contrast ${formatContrast(measured.contrast.ratio)} is below the ${measured.contrast.threshold}:1 minimum on its rendered backdrop`,
          hint: "Set a caption background color, change the caption text color, or move the cue over darker parts of the scene.",
          time,
          until: time,
        });
      }
    }

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        if (a.outside || b.outside) continue;
        const overlapWidth = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapHeight = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapWidth <= 0 || overlapHeight <= 0) continue;
        const overlapArea = overlapWidth * overlapHeight;
        const smallerArea = Math.min(a.width * a.height, b.width * b.height);
        if (smallerArea > 0 && overlapArea / smallerArea > overlapThreshold) {
          issues.push({
            code: "overlay-overlap",
            severity: "warning",
            target: `${a.id} + ${b.id}`,
            message: `Overlays "${a.id}" and "${b.id}" overlap while both are visible`,
            hint: "Separate their x/y positions or stagger their opacity tracks so they do not collide.",
            time,
            until: time,
          });
        }
      }
    }

    const frustum = cameraFrustum();
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    const protectedIds = new Set(checkOptions.safeArea?.entityIds ?? []);

    for (const record of entityOrder) {
      const entity = record.entity;
      if (entity.type !== "mesh" && entity.type !== "model") continue;
      if (!record.object.visible || record.opacity <= 0.05) continue;
      box.setFromObject(record.object);
      if (box.isEmpty()) continue;
      if (!frustum.intersectsBox(box)) {
        issues.push({
          code: "entity-offscreen",
          severity: "warning",
          target: entity.id,
          message: `Entity "${entity.id}" is outside the camera view while visible`,
          hint: "Adjust the camera, move the entity into frame, or fade it out before it leaves the shot.",
          time,
          until: time,
        });
        continue;
      }
      if (protectedIds.has(entity.id)) {
        const rect = entityScreenRect(record, box, corner);
        if (
          rect &&
          (rect.left < margins.left - tolerance ||
            rect.right > width - margins.right + tolerance ||
            rect.top < margins.top - tolerance ||
            rect.bottom > height - margins.bottom + tolerance)
        ) {
          issues.push({
            code: "entity-safe-area",
            severity: "warning",
            target: entity.id,
            message: `Protected entity "${entity.id}" extends outside the safe area`,
            hint: "Move or scale the entity, or adjust the camera so the protected subject stays inside the safe area.",
            time,
            until: time,
          });
        }
      }
    }

    return issues;
  };

  const probe = (): RuntimeProbe => {
    const measurements = measureTargets(false);
    const overlays: RuntimeProbeOverlay[] = overlayRecords.map((record) => {
      const measured = measurements.overlays[record.index];
      if (!measured || record.opacity <= 0.05) {
        return {
          id: record.overlay.id,
          opacity: record.opacity,
          present: false,
          inFrame: false,
          visible: false,
          rect: null,
        };
      }
      const inFrame = !measured.outside;
      return {
        id: record.overlay.id,
        opacity: record.opacity,
        present: true,
        inFrame,
        visible: inFrame,
        rect: measured.rect,
        text: record.overlay.text,
        color: measured.color,
        fontSizePx: measured.fontSizePx,
        fontWeight: measured.fontWeight,
        clipped: measured.clipped,
        contrast: measured.contrast,
      };
    });

    const captions: RuntimeProbeCaption[] = captionRecords.map((record) => {
      const measured = measurements.captions[record.index];
      if (!record.active || !measured) {
        return {
          id: record.caption.id,
          text: record.caption.text,
          start: record.caption.start,
          end: record.caption.end,
          present: false,
          inFrame: false,
          visible: false,
          rect: null,
        };
      }
      const inFrame = !measured.outside;
      return {
        id: record.caption.id,
        text: record.caption.text,
        start: record.caption.start,
        end: record.caption.end,
        present: true,
        inFrame,
        visible: inFrame,
        rect: measured.rect,
        clipped: measured.clipped,
        contrast: measured.contrast,
      };
    });

    const frustum = cameraFrustum();
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    const worldPosition = new THREE.Vector3();
    const entities: RuntimeProbeEntity[] = entityOrder.map((record) => {
      const entity = record.entity;
      record.object.getWorldPosition(worldPosition);
      const position: [number, number, number] = [worldPosition.x, worldPosition.y, worldPosition.z];
      if (entity.type === "group") {
        return {
          id: entity.id,
          type: entity.type,
          opacity: 1,
          present: false,
          inFrame: true,
          visible: false,
          position,
        };
      }
      const present = record.object.visible && record.opacity > 0.05;
      box.setFromObject(record.object);
      const inFrame = !box.isEmpty() && frustum.intersectsBox(box);
      const rect = box.isEmpty() ? null : entityScreenRect(record, box, corner);
      return {
        id: entity.id,
        type: entity.type,
        opacity: record.opacity,
        present,
        inFrame,
        visible: present && inFrame,
        position,
        rect,
      };
    });

    return { time: currentTime, width, height, overlays, captions, entities };
  };

  const info = (): RuntimeInfo => {
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      three: THREE.REVISION,
      width,
      height,
      webglVersion: String(gl.getParameter(gl.VERSION)),
      renderer: String(
        debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      ),
      vendor: String(
        debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      ),
      maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    };
  };

  const destroy = (): void => {
    window.removeEventListener("resize", fit);
    const disposedMaterials = new Set<THREE.Material>();
    threeScene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!material) return;
      for (const item of Array.isArray(material) ? material : [material]) {
        if (!item || disposedMaterials.has(item)) continue;
        disposedMaterials.add(item);
        const map = (item as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        item.dispose();
      }
    });
    renderer.dispose();
    renderer.forceContextLoss();
    viewport?.remove();
    stage.remove();
  };

  renderAt(0);

  return { renderAt, check, probe, info, destroy };
}
