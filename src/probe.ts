import type { Entity } from "./schema.js";

export interface RuntimeProbeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface RuntimeProbeContrast {
  ratio: number;
  threshold: number;
  ok: boolean;
  foreground: string;
  background: string;
}

export interface RuntimeProbeOverlay {
  id: string;
  opacity: number;
  present: boolean;
  inFrame: boolean;
  visible: boolean;
  rect: RuntimeProbeRect | null;
  text?: string;
  color?: string;
  fontSizePx?: number;
  fontWeight?: number;
  clipped?: boolean;
  contrast?: RuntimeProbeContrast | null;
}

export interface RuntimeProbeCaption {
  id: string;
  text: string;
  start: number;
  end: number;
  present: boolean;
  inFrame: boolean;
  visible: boolean;
  rect: RuntimeProbeRect | null;
  clipped?: boolean;
  contrast?: RuntimeProbeContrast | null;
}

export interface RuntimeProbeEntity {
  id: string;
  type: Entity["type"];
  opacity: number;
  present: boolean;
  inFrame: boolean;
  visible: boolean;
  position: [number, number, number];
  rect?: RuntimeProbeRect | null;
}

export interface RuntimeProbe {
  time: number;
  width: number;
  height: number;
  overlays: RuntimeProbeOverlay[];
  captions?: RuntimeProbeCaption[];
  entities: RuntimeProbeEntity[];
}

export interface RuntimeSafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
  entityIds?: string[];
}

export interface RuntimeCheckOptions {
  safeMargin?: number;
  overlapThreshold?: number;
  safeArea?: RuntimeSafeArea;
}
