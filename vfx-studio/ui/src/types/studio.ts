export type WorkspaceMode = "2d" | "3d";

export interface LayerTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  pivotX: number;
  pivotY: number;
  flipX: boolean;
  flipY: boolean;
}

export interface VfxNode {
  id: string;
  type: string;
  x: number;
  y: number;
  bypass?: boolean;
  data: Record<string, any>;
}

export interface VfxWire {
  id: string;
  from: string;
  to: string;
  port: string;
}

export interface VfxFile {
  format: "vfx-file/1";
  id: string;
  name: string;
  category?: string;
  subtype?: string;
  elements: string[];
  pipeline: "pixel" | "mc3d";
  playback: {
    mode: "oneshot" | "loop" | "travel";
    frames: number;
    fps: number;
  };
  anchor: {
    type: string;
    offset?: [number, number];
    scale?: number;
  };
  graph: {
    nodes: VfxNode[];
    wires: VfxWire[];
  };
  stage: {
    width?: number;
    height?: number;
    gridStep?: number;
    scene?: string;
    target?: string;
    zoom?: number;
    triggerFrame?: number;
    viewMode?: "2d" | "3d";
    cameraMode?: string;
    mcEnv?: string;
    debugPass?: string;
  };
  meta?: Record<string, any>;
}

export interface OpenTab {
  path: string;
  file: VfxFile;
  dirty: boolean;
  saveState: "saved" | "saving" | "dirty" | "error";
  undoStack: string[];
  redoStack: string[];
}

export interface GeneratedEntry {
  kind: string;
  id: string;
  name: string;
  description?: string;
  prompt?: string;
  mode?: string;
  hasBackup?: boolean;
  sketchData?: any;
  url: string;
  stageWidth?: number;
  stageHeight?: number;
  createdAt?: string;
  revertedAt?: string;
}

export interface LayerBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ClipRuntime {
  frame: number;
  version: number;
  render: {
    width: number;
    height: number;
    frameCount: number;
    fps: number;
    frames: Array<{ front: Uint8ClampedArray; back: Uint8ClampedArray }>;
    telemetry: Array<any>;
  } | null;
  baked: {
    durationSec: number;
    impacts: Array<{ t: number; strength: number }>;
    dryL: Float32Array;
    dryR: Float32Array;
    wetL: Float32Array;
    wetR: Float32Array;
    dryPeaks: Float32Array;
    wetPeaks: Float32Array;
    bakeMs: number;
    audit?: any;
    sfxCheck?: any;
  } | null;
  layerBoundsById: Record<string, LayerBounds>;
}
