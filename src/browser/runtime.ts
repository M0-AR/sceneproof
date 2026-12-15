import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type {
  Entity,
  Geometry,
  Light,
  Material as MaterialDef,
  Overlay,
  OverlayOrigin,
  Scale,
  Scene,
  Track,
  TrackProperty,
  Vec3,
} from "../schema.js";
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
}

export interface MountOptions {
  fontUrl?: string;
  assetBaseUrl?: string;
  fit?: boolean;
}

export interface CheckOptions {
  safeMargin?: number;
  overlapThreshold?: number;
}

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
  wrapper: HTMLDivElement;
  inner: HTMLDivElement;
  baseFractions: [number, number];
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
  style.textContent = ".sp-overlay-root{position:absolute;inset:0;overflow:hidden;pointer-events:none}.sp-overlay-wrap{position:absolute;width:0;height:0;pointer-events:none}.sp-overlay-inner{position:absolute;left:0;top:0;box-sizing:border-box;margin:0;white-space:pre-line;will-change:transform,opacity,filter}";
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
  scene: Scene,
  options: MountOptions = {},
): Promise<RuntimeHandle> {
  const host = typeof container === "string" ? document.querySelector<HTMLElement>(container) : container;
  if (!host) throw new Error("SceneProof mount container not found");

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
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

  const overlayRecords: OverlayRecord[] = scene.overlays.map((overlay) => {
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
      wrapper,
      inner,
      baseFractions: [overlay.x, overlay.y],
      opacity: overlay.opacity,
    };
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
      record.wrapper.style.left = `${x * 100}%`;
      record.wrapper.style.top = `${y * 100}%`;
      record.inner.style.transform = `translate(${-origin[0] * 100}%, ${-origin[1] * 100}%) scale(${scale})`;
      record.inner.style.opacity = String(opacity);
      record.inner.style.filter = blur > 0.001 ? `blur(${px(blur * designUnit)})` : "none";
    }

    threeScene.updateMatrixWorld(true);
    renderer.render(threeScene, camera);
  };

  const check = (checkOptions: CheckOptions = {}): RuntimeIssue[] => {
    const issues: RuntimeIssue[] = [];
    const safeMargin = checkOptions.safeMargin ?? 0.05;
    const overlapThreshold = checkOptions.overlapThreshold ?? 0.15;
    const time = currentTime;
    const stageRect = stage.getBoundingClientRect();
    const scaleX = stageRect.width > 0 ? width / stageRect.width : 1;
    const scaleY = stageRect.height > 0 ? height / stageRect.height : 1;

    interface Rect {
      id: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
      outside: boolean;
    }
    const rects: Rect[] = [];
    const marginX = width * safeMargin;
    const marginY = height * safeMargin;
    const tolerance = 1;

    for (const record of overlayRecords) {
      if (record.opacity <= 0.05) continue;
      const domRect = record.inner.getBoundingClientRect();
      if (domRect.width <= 0 || domRect.height <= 0) continue;
      const left = (domRect.left - stageRect.left) * scaleX;
      const top = (domRect.top - stageRect.top) * scaleY;
      const right = (domRect.right - stageRect.left) * scaleX;
      const bottom = (domRect.bottom - stageRect.top) * scaleY;
      const outside =
        left < -tolerance ||
        top < -tolerance ||
        right > width + tolerance ||
        bottom > height + tolerance;
      const rect: Rect = {
        id: record.overlay.id,
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
        outside,
      };
      rects.push(rect);

      if (outside) {
        issues.push({
          code: "overlay-offscreen",
          severity: "warning",
          target: record.overlay.id,
          message: `Overlay "${record.overlay.id}" extends outside the ${width}x${height} canvas`,
          hint: "Move it inward with x/y or reduce fontSize/scale so the whole overlay stays in frame.",
          time,
          until: time,
        });
        continue;
      }
      if (
        left < marginX - tolerance ||
        right > width - marginX + tolerance ||
        top < marginY - tolerance ||
        bottom > height - marginY + tolerance
      ) {
        issues.push({
          code: "overlay-safe-area",
          severity: "warning",
          target: record.overlay.id,
          message: `Overlay "${record.overlay.id}" intrudes into the ${Math.round(safeMargin * 100)}% safe margin`,
          hint: `Keep key text at least ${Math.round(marginX)}px from the horizontal edges and ${Math.round(marginY)}px from the vertical edges.`,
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

    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();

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
      }
    }

    return issues;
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

  return { renderAt, check, info, destroy };
}
