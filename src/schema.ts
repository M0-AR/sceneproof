import { z } from "zod";
import { EASE_NAMES } from "./shared/easing.js";

export const MAX_DURATION = 600;
export const MAX_FRAMES = 36_000;
export const DEFAULT_BACKGROUND_COLOR = "#0b1020";
export const DEFAULT_CAMERA = {
  fov: 35,
  position: [0, 0, 8] as [number, number, number],
  target: [0, 0, 0] as [number, number, number],
  near: 0.1,
  far: 200,
};

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const HexColorSchema = z
  .string()
  .regex(HEX_COLOR, "Use a 3- or 6-digit hex color such as #23d5ff");

export const IdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    "Use 1-64 characters: letters, digits, '_' or '-', starting with a letter",
  );

export const Vec2Schema = z.tuple([z.number(), z.number()]);
export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
export const PositiveVec3Schema = z.tuple([
  z.number().positive(),
  z.number().positive(),
  z.number().positive(),
]);

export type Vec2 = z.infer<typeof Vec2Schema>;
export type Vec3 = z.infer<typeof Vec3Schema>;

const UnitInterval = z.number().min(0).max(1);
export const EaseSchema = z.enum(EASE_NAMES);

export const ScaleSchema = z.union([
  z.number().min(0),
  z.tuple([z.number().min(0), z.number().min(0), z.number().min(0)]),
]);
export type Scale = z.infer<typeof ScaleSchema>;

const transformFields = {
  parent: IdSchema.optional(),
  position: Vec3Schema.default([0, 0, 0]),
  rotation: Vec3Schema.default([0, 0, 0]),
  scale: ScaleSchema.default(1),
};

export const SphereGeometrySchema = z.strictObject({
  type: z.literal("sphere"),
  radius: z.number().positive().max(1000).default(0.5),
  widthSegments: z.int().min(3).max(128).default(48),
  heightSegments: z.int().min(2).max(128).default(32),
});

export const BoxGeometrySchema = z.strictObject({
  type: z.literal("box"),
  width: z.number().positive().max(1000).default(1),
  height: z.number().positive().max(1000).default(1),
  depth: z.number().positive().max(1000).default(1),
  radius: z.number().min(0).max(500).default(0.04),
});

export const CylinderGeometrySchema = z.strictObject({
  type: z.literal("cylinder"),
  radiusTop: z.number().min(0).max(1000).default(0.5),
  radiusBottom: z.number().min(0).max(1000).default(0.5),
  height: z.number().positive().max(1000).default(1),
  radialSegments: z.int().min(3).max(128).default(48),
  heightSegments: z.int().min(1).max(64).default(1),
  openEnded: z.boolean().default(false),
});

export const TorusGeometrySchema = z.strictObject({
  type: z.literal("torus"),
  radius: z.number().positive().max(1000).default(0.5),
  tube: z.number().positive().max(1000).default(0.12),
  radialSegments: z.int().min(3).max(64).default(24),
  tubularSegments: z.int().min(3).max(256).default(96),
  arcDegrees: z.number().positive().max(360).default(360),
});

export const PlaneGeometrySchema = z.strictObject({
  type: z.literal("plane"),
  width: z.number().positive().max(1000).default(1),
  height: z.number().positive().max(1000).default(1),
});

export const CircleGeometrySchema = z.strictObject({
  type: z.literal("circle"),
  radius: z.number().positive().max(1000).default(0.5),
  segments: z.int().min(3).max(256).default(64),
});

export const ConeGeometrySchema = z.strictObject({
  type: z.literal("cone"),
  radius: z.number().positive().max(1000).default(0.5),
  height: z.number().positive().max(1000).default(1),
  radialSegments: z.int().min(3).max(128).default(48),
  heightSegments: z.int().min(1).max(64).default(1),
  openEnded: z.boolean().default(false),
});

export const RingGeometrySchema = z.strictObject({
  type: z.literal("ring"),
  innerRadius: z.number().min(0).max(1000).default(0.3),
  outerRadius: z.number().positive().max(1000).default(0.5),
  thetaSegments: z.int().min(3).max(256).default(64),
  phiSegments: z.int().min(1).max(16).default(1),
});

export const CapsuleGeometrySchema = z.strictObject({
  type: z.literal("capsule"),
  radius: z.number().positive().max(1000).default(0.25),
  length: z.number().min(0).max(1000).default(0.75),
  capSegments: z.int().min(2).max(32).default(12),
  radialSegments: z.int().min(4).max(64).default(32),
});

export const GeometrySchema = z.discriminatedUnion("type", [
  SphereGeometrySchema,
  BoxGeometrySchema,
  CylinderGeometrySchema,
  TorusGeometrySchema,
  PlaneGeometrySchema,
  CircleGeometrySchema,
  ConeGeometrySchema,
  RingGeometrySchema,
  CapsuleGeometrySchema,
]);

export type Geometry = z.infer<typeof GeometrySchema>;

export const MaterialSchema = z.strictObject({
  color: HexColorSchema.default("#ffffff"),
  metalness: UnitInterval.default(0),
  roughness: UnitInterval.default(0.5),
  emissive: HexColorSchema.default("#000000"),
  emissiveIntensity: z.number().min(0).max(100).default(1),
  clearcoat: UnitInterval.default(0),
  clearcoatRoughness: UnitInterval.default(0),
  sheen: UnitInterval.default(0),
  sheenRoughness: UnitInterval.default(0.5),
  sheenColor: HexColorSchema.default("#ffffff"),
  transmission: UnitInterval.default(0),
  thickness: z.number().min(0).max(100).default(0),
  ior: z.number().min(1).max(2.333).default(1.5),
  opacity: UnitInterval.default(1),
  transparent: z.boolean().optional(),
  depthWrite: z.boolean().default(true),
  side: z.enum(["front", "back", "double"]).default("front"),
  flatShading: z.boolean().default(false),
  wireframe: z.boolean().default(false),
  envMapIntensity: z.number().min(0).max(10).default(1),
});

export type Material = z.infer<typeof MaterialSchema>;

const ShadowFields = {
  castShadow: z.boolean().default(false),
  shadowMapSize: z.int().min(128).max(4096).default(2048),
  shadowBias: z.number().min(-0.1).max(0.1).default(-0.0005),
  shadowNormalBias: z.number().min(0).max(0.2).default(0.02),
  shadowRadius: z.number().min(0).max(20).default(2),
};

export const AmbientLightSchema = z.strictObject({
  type: z.literal("ambient"),
  color: HexColorSchema.default("#ffffff"),
  intensity: z.number().min(0).max(100).default(0.4),
});

export const HemisphereLightSchema = z.strictObject({
  type: z.literal("hemisphere"),
  skyColor: HexColorSchema.default("#ffffff"),
  groundColor: HexColorSchema.default("#404040"),
  intensity: z.number().min(0).max(100).default(0.8),
});

export const DirectionalLightSchema = z.strictObject({
  type: z.literal("directional"),
  color: HexColorSchema.default("#ffffff"),
  intensity: z.number().min(0).max(100).default(2),
  position: Vec3Schema.default([4, 6, 4]),
  target: Vec3Schema.default([0, 0, 0]),
  castShadow: z.boolean().default(true),
  shadowMapSize: z.int().min(128).max(4096).default(2048),
  shadowBias: z.number().min(-0.1).max(0.1).default(-0.0005),
  shadowNormalBias: z.number().min(0).max(0.2).default(0.02),
  shadowRadius: z.number().min(0).max(20).default(2),
});

export const PointLightSchema = z.strictObject({
  type: z.literal("point"),
  color: HexColorSchema.default("#ffffff"),
  intensity: z.number().min(0).max(100000).default(40),
  position: Vec3Schema.default([2, 3, 2]),
  distance: z.number().min(0).max(1000).default(0),
  decay: z.number().min(0).max(4).default(2),
  ...ShadowFields,
});

export const SpotLightSchema = z.strictObject({
  type: z.literal("spot"),
  color: HexColorSchema.default("#ffffff"),
  intensity: z.number().min(0).max(100000).default(80),
  position: Vec3Schema.default([3, 5, 3]),
  target: Vec3Schema.default([0, 0, 0]),
  angleDegrees: z.number().positive().max(89).default(30),
  penumbra: UnitInterval.default(0.4),
  distance: z.number().min(0).max(1000).default(0),
  decay: z.number().min(0).max(4).default(2),
  ...ShadowFields,
});

export const LightSchema = z.discriminatedUnion("type", [
  AmbientLightSchema,
  HemisphereLightSchema,
  DirectionalLightSchema,
  PointLightSchema,
  SpotLightSchema,
]);

export type Light = z.infer<typeof LightSchema>;

const GroupEntitySchema = z.strictObject({
  type: z.literal("group"),
  id: IdSchema,
  ...transformFields,
});

const MeshEntitySchema = z.strictObject({
  type: z.literal("mesh"),
  id: IdSchema,
  geometry: GeometrySchema,
  material: IdSchema,
  ...transformFields,
  opacity: UnitInterval.default(1),
  visible: z.boolean().default(true),
  castShadow: z.boolean().default(true),
  receiveShadow: z.boolean().default(true),
});

const ModelEntitySchema = z.strictObject({
  type: z.literal("model"),
  id: IdSchema,
  src: z.string().min(1).max(512),
  ...transformFields,
  opacity: UnitInterval.default(1),
  visible: z.boolean().default(true),
  castShadow: z.boolean().default(true),
  receiveShadow: z.boolean().default(true),
});

const ParticlesEntitySchema = z.strictObject({
  type: z.literal("particles"),
  id: IdSchema,
  count: z.int().min(1).max(5000).default(200),
  area: PositiveVec3Schema.default([8, 4, 4]),
  size: z.number().positive().max(10).default(0.06),
  color: HexColorSchema.default("#ffffff"),
  opacity: UnitInterval.default(0.8),
  drift: Vec3Schema.default([0, 0.05, 0]),
  seed: z.int().min(0).max(2_147_483_647).default(1),
  ...transformFields,
  visible: z.boolean().default(true),
});

export const EntitySchema = z.discriminatedUnion("type", [
  GroupEntitySchema,
  MeshEntitySchema,
  ModelEntitySchema,
  ParticlesEntitySchema,
]);

export type Entity = z.infer<typeof EntitySchema>;
export type EntityType = Entity["type"];
export type GroupEntity = z.infer<typeof GroupEntitySchema>;
export type MeshEntity = z.infer<typeof MeshEntitySchema>;
export type ModelEntity = z.infer<typeof ModelEntitySchema>;
export type ParticlesEntity = z.infer<typeof ParticlesEntitySchema>;

export const OVERLAY_ORIGINS = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;
export type OverlayOrigin = (typeof OVERLAY_ORIGINS)[number];

export const OverlayBackgroundSchema = z.strictObject({
  color: HexColorSchema.default("#ffffff"),
  paddingX: z.number().min(0).max(200).default(20),
  paddingY: z.number().min(0).max(200).default(10),
  radius: z.number().min(0).max(400).default(999),
  borderColor: HexColorSchema.optional(),
  borderWidth: z.number().min(0).max(20).default(0),
});

export const OverlayShadowSchema = z.strictObject({
  color: HexColorSchema.default("#000000"),
  blur: z.number().min(0).max(200).default(24),
  x: z.number().min(-200).max(200).default(0),
  y: z.number().min(-200).max(200).default(8),
});

export const OverlaySchema = z.strictObject({
  id: IdSchema,
  text: z.string().min(1).max(3000),
  x: z.number().min(-2).max(3).default(0.5),
  y: z.number().min(-2).max(3).default(0.5),
  origin: z.enum(OVERLAY_ORIGINS).default("center"),
  textAlign: z.enum(["left", "center", "right"]).default("center"),
  fontSize: z.number().min(4).max(512).default(64),
  fontWeight: z.int().min(100).max(900).default(600),
  letterSpacing: z.number().min(-20).max(100).default(0),
  lineHeight: z.number().min(0.5).max(3).default(1.05),
  color: HexColorSchema.default("#ffffff"),
  opacity: UnitInterval.default(1),
  scale: z.number().min(0).max(20).default(1),
  blur: z.number().min(0).max(100).default(0),
  maxWidth: z.number().positive().max(8192).optional(),
  textTransform: z.enum(["none", "uppercase", "lowercase"]).default("none"),
  fontStyle: z.enum(["normal", "italic"]).default("normal"),
  background: OverlayBackgroundSchema.optional(),
  shadow: OverlayShadowSchema.optional(),
});

export type Overlay = z.infer<typeof OverlaySchema>;

export const GradientStopSchema = z.strictObject({
  color: HexColorSchema,
  at: UnitInterval,
});

export const SolidBackgroundSchema = z.strictObject({
  type: z.literal("solid"),
  color: HexColorSchema,
});

export const LinearBackgroundSchema = z.strictObject({
  type: z.literal("linear"),
  angle: z.number().min(0).max(360).default(180),
  stops: z.array(GradientStopSchema).min(2).max(8),
});

export const RadialBackgroundSchema = z.strictObject({
  type: z.literal("radial"),
  shape: z.enum(["circle", "ellipse"]).default("ellipse"),
  position: z
    .tuple([z.number().min(-100).max(200), z.number().min(-100).max(200)])
    .default([50, 50]),
  stops: z.array(GradientStopSchema).min(2).max(8),
});

export const BackgroundSchema = z
  .discriminatedUnion("type", [
    SolidBackgroundSchema,
    LinearBackgroundSchema,
    RadialBackgroundSchema,
  ])
  .default({ type: "solid", color: DEFAULT_BACKGROUND_COLOR });

export type Background = z.infer<typeof BackgroundSchema>;

export const CameraSchema = z
  .strictObject({
    fov: z.number().min(1).max(120).default(35),
    position: Vec3Schema.default([0, 0, 8]),
    target: Vec3Schema.default([0, 0, 0]),
    near: z.number().positive().max(1000).default(0.1),
    far: z.number().positive().max(10_000).default(200),
  })
  .default(DEFAULT_CAMERA);

export type Camera = z.infer<typeof CameraSchema>;

export const FogSchema = z.strictObject({
  color: HexColorSchema.default("#0b1020"),
  near: z.number().min(0).max(10_000).default(4),
  far: z.number().positive().max(20_000).default(25),
});

export type Fog = z.infer<typeof FogSchema>;

export const LookSchema = z
  .strictObject({
    exposure: z.number().min(0.05).max(10).default(1),
    vignette: UnitInterval.default(0),
    environmentIntensity: z.number().min(0).max(5).default(1),
  })
  .default({ exposure: 1, vignette: 0, environmentIntensity: 1 });

export type Look = z.infer<typeof LookSchema>;

export const TRACK_PROPERTIES = [
  "position",
  "rotation",
  "scale",
  "opacity",
  "target",
  "fov",
  "x",
  "y",
  "blur",
] as const;

export type TrackProperty = (typeof TRACK_PROPERTIES)[number];

export const TrackPropertySchema = z.enum(TRACK_PROPERTIES);

export const KeyframeSchema = z.strictObject({
  t: z.number().min(0),
  value: z.union([z.number(), Vec3Schema]),
  ease: EaseSchema.optional(),
});

export const TrackSchema = z.strictObject({
  target: IdSchema,
  property: TrackPropertySchema,
  keys: z.array(KeyframeSchema).min(1).max(2000),
});

export type Keyframe = z.infer<typeof KeyframeSchema>;
export type Track = z.infer<typeof TrackSchema>;

export const DEFAULT_SAFE_AREA = {
  top: 0.05,
  right: 0.05,
  bottom: 0.05,
  left: 0.05,
  entityIds: [] as string[],
};

export const SafeAreaSchema = z.strictObject({
  top: z.number().min(0).max(0.45).default(0.05),
  right: z.number().min(0).max(0.45).default(0.05),
  bottom: z.number().min(0).max(0.45).default(0.05),
  left: z.number().min(0).max(0.45).default(0.05),
  entityIds: z.array(IdSchema).max(500).default([]),
});

export type SafeArea = z.infer<typeof SafeAreaSchema>;

export const ExportPresetSchema = z.strictObject({
  id: IdSchema,
  width: z.int().min(16).max(4096),
  height: z.int().min(16).max(4096),
  fps: z.int().min(1).max(120).optional(),
  safeArea: SafeAreaSchema.default(DEFAULT_SAFE_AREA),
});

export type ExportPreset = z.infer<typeof ExportPresetSchema>;

export const CAPTION_POSITIONS = ["bottom", "top", "center"] as const;
export const CAPTION_STYLES = ["minimal", "bold-pop", "boxed", "karaoke"] as const;

export const CaptionWordSchema = z.strictObject({
  text: z.string().min(1).max(100),
  start: z.number().min(0),
  end: z.number().min(0),
});

export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const CaptionSchema = z.strictObject({
  id: IdSchema,
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string().min(1).max(500),
  language: z.string().min(2).max(16).optional(),
  words: z.array(CaptionWordSchema).min(1).max(100).optional(),
  position: z.enum(CAPTION_POSITIONS).default("bottom"),
  style: z.enum(CAPTION_STYLES).default("minimal"),
  color: HexColorSchema.default("#ffffff"),
  background: HexColorSchema.optional(),
  maxCharsPerLine: z.int().min(10).max(120).default(42),
  maxLines: z.int().min(1).max(4).default(2),
  maxCps: z.number().min(1).max(60).default(17),
  minDuration: z.number().min(0).max(60).default(1.2),
  fontSize: z.number().min(12).max(160).default(44),
});

export type Caption = z.infer<typeof CaptionSchema>;

export const MetaSchema = z
  .strictObject({
    title: z.string().max(200).optional(),
    description: z.string().max(2000).optional(),
    author: z.string().max(200).optional(),
    createdAt: z.string().max(64).optional(),
  })
  .default({});

export const CanvasSchema = z
  .strictObject({
    width: z.int().min(16).max(4096).default(1920),
    height: z.int().min(16).max(4096).default(1080),
  })
  .default({ width: 1920, height: 1080 });

export const SceneSchema = z.strictObject({
  $schema: z.string().max(500).optional(),
  version: z.literal(1).default(1),
  meta: MetaSchema,
  canvas: CanvasSchema,
  fps: z.int().min(1).max(120).default(30),
  duration: z.number().positive().max(MAX_DURATION),
  background: BackgroundSchema,
  environment: z.enum(["studio", "none"]).default("studio"),
  look: LookSchema,
  fog: FogSchema.optional(),
  camera: CameraSchema,
  lights: z.array(LightSchema).max(16).optional(),
  materials: z.record(IdSchema, MaterialSchema).default({}),
  entities: z.array(EntitySchema).max(500).default([]),
  overlays: z.array(OverlaySchema).max(100).default([]),
  tracks: z.array(TrackSchema).max(1000).default([]),
  captions: z.array(CaptionSchema).max(500).default([]),
  exports: z.array(ExportPresetSchema).max(12).default([]),
});

export type Scene = z.infer<typeof SceneSchema>;
export type SceneInput = z.input<typeof SceneSchema>;

export function sceneJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(SceneSchema, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
}
