import type { Scene } from "./schema.js";

export interface SceneSummary {
  width: number;
  height: number;
  fps: number;
  duration: number;
  frames: number;
  entities: number;
  overlays: number;
  tracks: number;
  materials: number;
}

export function summarizeScene(scene: Scene): SceneSummary {
  return {
    width: scene.canvas.width,
    height: scene.canvas.height,
    fps: scene.fps,
    duration: scene.duration,
    frames: Math.max(1, Math.round(scene.duration * scene.fps)),
    entities: scene.entities.length,
    overlays: scene.overlays.length,
    tracks: scene.tracks.length,
    materials: Object.keys(scene.materials).length,
  };
}
