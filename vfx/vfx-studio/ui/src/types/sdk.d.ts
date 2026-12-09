declare module "@sdk/*" {
  const anyExport: any;
  export default anyExport;
  export const createRegistry: any;
  export const compileVfxFile: any;
  export const createVfxFile: any;
  export const migrateFromVfxGraph: any;
  export const VFX_FILE_FORMAT: string;
  export const makeDefaultRibbonNode: any;
  export const makeDefaultProjectileNode: any;
  export const makeDefaultBeamNode: any;
  export const makeDefaultEmitterNode: any;
  export const PIXEL_NODE_TYPES: Set<string>;
  export const cardFrames: any;
  export const renderClip: any;
  export const renderSingleFramePreview: any;
  export const renderTexturePreview: any;
  export const bakeClipAudio: any;
  export const MATERIALS: Record<string, any>;
  export const SR: number;
  export const clamp: (v: number, lo?: number, hi?: number) => number;
  export const DEFAULT_TRANSFORM: any;
  export const normalizeTransform: any;
  export const standardTimeline: any; // PixelPipeline
  export const overBlack: (rgba: Uint8ClampedArray) => Uint8ClampedArray; // PixelPipeline
}
