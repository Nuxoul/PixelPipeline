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
  export const makeDefaultMcShaderNode: any;
  export const makeDefaultMcPostFxNode: any;
  export const PIXEL_NODE_TYPES: Set<string>;
  export const MC_NODE_TYPES: Set<string>;
  export const compileMc3dScene: any;
  export const renderClip: any;
  export const renderSingleFramePreview: any;
  export const renderTexturePreview: any;
  export const bakeClipAudio: any;
  export const MATERIALS: Record<string, any>;
  export const SR: number;
  export const clamp: (v: number, lo?: number, hi?: number) => number;
  export const DEFAULT_TRANSFORM: any;
  export const normalizeTransform: any;
}

declare module "@sdk/mc3d/stage-3d.js" {
  export class Stage3D {
    ok: boolean;
    constructor(canvas: HTMLCanvasElement);
    setScene(scene: any): void;
    setOptions(opts: any): void;
    render(frame: number, timeSec: number, renderData: any): void;
  }
}
