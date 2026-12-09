/**
 * Runtime-Agnostic HostBridge Interface shared between Web HTTP mode (`server.mjs`)
 * and Electron Desktop IPC mode (`electron/main.ts` + `preload.ts`).
 */

export type PipelineMode = "pixel" | "mc3d";

export interface FsEntry {
  type: "file" | "folder";
  name: string;
  fileName?: string;
  path: string;
  subtype?: string;
  elements?: string[];
  updatedAt?: string;
  children?: FsEntry[];
}

export interface GenerateProgressEvent {
  type?: "meta" | "progress" | "ping" | "result" | "blueprint" | "part_status";
  jobId?: string;
  stage?: string;
  status?: "queued" | "running" | "sandbox" | "retry" | "done" | "error";
  model?: string;
  referenceFidelity?: number;
  chars?: number;
  reasoningChars?: number;
  thinkingDelta?: string;
  codeDelta?: string;
  handoffReason?: string;
  text?: string;
  partId?: string;
  partName?: string;
  zOrder?: number;
  frameStart?: number;
  peakFrame?: number;
  frameEnd?: number;
  attempt?: number;
  reason?: string;
  blueprint?: unknown;
  data?: unknown;
}

export interface StudioHostBridge {
  readonly runtime: "web" | "electron";

  // Project Filesystem & Templates
  fetchTree(): Promise<FsEntry[]>;
  readFile(relPath: string): Promise<Record<string, any>>;
  writeFile(relPath: string, data: Record<string, any>): Promise<{ ok: boolean; path: string; updatedAt: string }>;
  mkdir(relPath: string): Promise<{ ok: boolean; path: string }>;
  moveEntry(from: string, to: string): Promise<{ ok: boolean; from: string; to: string }>;
  deleteEntry(relPath: string): Promise<{ ok: boolean; deleted: string }>;
  fetchTemplates(): Promise<any[]>;

  // Catalog & Custom Shapes
  fetchCatalog(): Promise<{ hidden: string[]; customPalettes: any[] }>;
  saveCatalog(patch: { hidden?: string[]; customPalettes?: any[] }): Promise<{ hidden: string[]; customPalettes: any[] }>;
  fetchShapes(): Promise<any[]>;
  saveShape(shape: any): Promise<{ ok: boolean; shape: any; shapes: any[] }>;
  deleteShape(id: string): Promise<{ ok: boolean; shapes: any[] }>;
  submitSketchRequest(payload: any): Promise<any>;

  // AI Channel & Dynamic Modules
  fetchAiConfig(): Promise<any>;
  saveAiConfig(patch: any): Promise<any>;
  testAiConnection(draft?: any): Promise<any>;
  fetchGeneratedManifest(): Promise<any[]>;
  deleteGeneratedAsset(kind: string, id: string): Promise<any>;
  revertGeneratedAsset(kind: string, id: string): Promise<any>;
  resolveGeneratedModuleUrl(kind: string, id: string, versionTag?: string | number): string;

  // Streaming AI Generation (with Blueprint, Parallel Sub-Parts, and Manual Handoff)
  generateAssetStream(
    payload: Record<string, any>,
    onEvent: (ev: GenerateProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<any>;
  handoffGenerateJob(jobId: string): Promise<{ ok: boolean }>;

  // Export Pipelines
  exportMp4(payload: {
    fps: number;
    frames: string[];
    wavBase64?: string;
    transparent?: boolean;
    outSize?: number;
    outWidth?: number;
    outHeight?: number;
  }): Promise<{ blob: Blob; alphaFallback: boolean }>;
  exportMc3d(fileObj: Record<string, any>, opts?: { namespace?: string; outSubdir?: string }): Promise<any>;

  // Reference Cards (.vfxcard) — populated in M3
  listCards?(): Promise<any[]>;
  getCard?(id: string): Promise<any>;
  saveCard?(payload: any): Promise<any>;
  deleteCard?(id: string): Promise<any>;
  exportCardBundle?(id: string): Promise<any>;
  importCardFromPackage?(payload: any): Promise<any>;
  importPixelfxSample?(payload: any): Promise<any>;
  splitGeneratedAsset?(payload: { assetId: string; baseName?: string; sourceOverride?: string; customAudio?: boolean }): Promise<any>;

  // Studio Settings & Direct Disk Export
  fetchSettings?(): Promise<{ theme: "dark" | "light"; exportDir: string; alsoBrowserDownload: boolean }>;
  saveSettings?(patch: Partial<{ theme: "dark" | "light"; exportDir: string; alsoBrowserDownload: boolean }>): Promise<{ theme: "dark" | "light"; exportDir: string; alsoBrowserDownload: boolean }>;
  saveExportToDisk?(payload: { filename: string; base64: string; subdir?: string; exportDir?: string }): Promise<{ ok: boolean; savedPath: string; exportDir: string }>;
  fetchGeneratedSource?(kind: string, id: string): Promise<string>;

  // Audio Pro Bridge (earshot) — populated in M4
  getAudioCapabilities?(): Promise<{ nativeForge: boolean; earshotCli: boolean; earshotVersion?: string }>;
  fitAudioSample?(payload: any): Promise<any>;
  checkAudioQuality?(payload: any): Promise<any>;
}
