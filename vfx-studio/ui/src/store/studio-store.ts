import { create } from "zustand";
import { createRegistry } from "@sdk/assets/registry.js";
import {
  compileVfxFile,
  createVfxFile,
  makeDefaultBeamNode,
  makeDefaultEmitterNode,
  makeDefaultMcPostFxNode,
  makeDefaultMcShaderNode,
  makeDefaultProjectileNode,
  makeDefaultRibbonNode,
  normalizeStageSize
} from "@sdk/core/vfx-file.js";
import { renderClip, renderSingleFramePreview } from "@sdk/core/pipeline.js";
import { bakeClipAudio } from "@sdk/audio/clip-audio.js";
import { DEFAULT_TRANSFORM, normalizeTransform } from "@sdk/core/transform.js";
import { PIXEL_NODE_TYPES, MC_NODE_TYPES, LAYER_NODE_TYPES } from "@sdk/core/categories.js";
import { getHostBridge } from "@ui/bridge/index";
import i18n from "@ui/i18n";
import { computeDenseAutoLayout, findSmartNodePosition } from "@ui/utils/node-layout.js";
import type {
  ClipRuntime,
  GeneratedEntry,
  LayerBounds,
  LayerTransform,
  OpenTab,
  VfxFile,
  VfxNode,
  WorkspaceMode
} from "@ui/types/studio";
import type { FsEntry } from "@host/bridge-types";

const MAX_UNDO = 50;
let uidSeq = 1;
const nextUid = (p: string) => `${p}_${Date.now().toString(36)}_${(uidSeq++).toString(36)}`;

export type AppSection = "workbench" | "gallery" | "settings";

export interface StudioSettings {
  theme: "dark" | "light";
  exportDir: string;
  alsoBrowserDownload: boolean;
}

const DEFAULT_SETTINGS: StudioSettings = {
  theme: "dark",
  exportDir: "",
  alsoBrowserDownload: true
};

// Singleton Worker + caches outside React state to avoid noisy re-renders
let bakeWorker: Worker | null = null;
let workerJobSeq = 1;
let latestBakeJobId = 0;
const pendingWorkerJobs = new Map<number, { apply: (r: any, b: any) => void; fallback: () => void }>();
const loadedMainModules = new Map<string, any>();
const singleFrameCache = new Map<string, any>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function ensureWorker(): Worker | null {
  if (bakeWorker !== null) return bakeWorker;
  try {
    bakeWorker = new Worker(new URL("../workers/bake-worker.ts", import.meta.url), { type: "module" });
    bakeWorker.onmessage = e => {
      const { jobId, ok, render, baked } = e.data || {};
      const job = pendingWorkerJobs.get(jobId);
      if (!job) return;
      pendingWorkerJobs.delete(jobId);
      // Drop any superseded out-of-order bake so stale renders can never overwrite newer state
      if (jobId !== latestBakeJobId) return;
      if (!ok) job.fallback();
      else job.apply(render, baked);
    };
    bakeWorker.onerror = () => {
      bakeWorker = null;
      const latest = pendingWorkerJobs.get(latestBakeJobId);
      pendingWorkerJobs.clear();
      if (latest) latest.fallback();
    };
  } catch {
    bakeWorker = null;
  }
  return bakeWorker;
}

function applyThemeToDom(theme: "dark" | "light") {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  }
}

export function inferAutoWirePort(fromType: string, toType: string, workspaceMode: WorkspaceMode): string | null {
  const isRibbonLike = ["ribbon", "curve", "projectile", "beam"].includes(toType);
  const isBodyLike = ["body", "custom_shape", "emitter", "composite"].includes(toType);

  if (fromType === "palette") {
    if (isRibbonLike || isBodyLike || toType === "element") return "palette";
  } else if (fromType === "element") {
    if (isRibbonLike || isBodyLike || toType === "trait") return "element";
  } else if (fromType === "trait") {
    if (isRibbonLike || isBodyLike) return "trait";
  } else if (fromType === "texture") {
    if (isRibbonLike || toType === "composite") return "texture";
  } else if (fromType === "mc_shader" && workspaceMode === "3d") {
    if (isRibbonLike || (isBodyLike && toType !== "emitter")) return "shader";
  }
  return null;
}

export function findNodeOrChild(nodes: VfxNode[], id: string): { node: VfxNode; parentComposite: VfxNode | null } | null {
  for (const n of nodes || []) {
    if (n.id === id) return { node: n, parentComposite: null };
    if (n.type === "composite" && Array.isArray(n.data?.children)) {
      const child = (n.data.children as VfxNode[]).find(c => c.id === id);
      if (child) return { node: child, parentComposite: n };
    }
  }
  return null;
}

function flattenFsFiles(list: FsEntry[]): FsEntry[] {
  const out: FsEntry[] = [];
  for (const it of list || []) {
    if (it.type === "file") out.push(it);
    else if (it.type === "folder" && it.children) out.push(...flattenFsFiles(it.children));
  }
  return out;
}

function buildBoundsById(telemetry: any[]): Record<string, LayerBounds> {
  const out: Record<string, LayerBounds> = {};
  for (const t of telemetry || []) {
    if (t.layerId && t.bounds) {
      out[t.layerId] = t.bounds;
      if (t.parentCompositeId) {
        const prev = out[t.parentCompositeId];
        if (!prev) {
          out[t.parentCompositeId] = { ...t.bounds };
        } else {
          out[t.parentCompositeId] = {
            minX: Math.min(prev.minX, t.bounds.minX),
            minY: Math.min(prev.minY, t.bounds.minY),
            maxX: Math.max(prev.maxX, t.bounds.maxX),
            maxY: Math.max(prev.maxY, t.bounds.maxY)
          };
        }
      }
    }
  }
  return out;
}

export interface StudioState {
  booted: boolean;
  activeSection: AppSection;
  workspaceMode: WorkspaceMode;
  leftDockOpen: boolean;
  leftTab: "files" | "nodes";
  rightDockOpen: boolean;
  timelineOpen: boolean;
  composerOpen: boolean;

  studioSettings: StudioSettings;
  entries: FsEntry[];
  templates: any[];
  hiddenNodes: string[];
  customPalettes: any[];
  customShapes: any[];
  generatedManifest: GeneratedEntry[];
  cards: any[];
  aiConfig: any;
  registry: any;

  tabs: OpenTab[];
  activePath: string | null;
  selectedNodeIds: string[];
  activeCompositeChildId: string | null;

  playing: boolean;
  muted: boolean;
  whitebox: boolean;
  currentFrame: number;
  previewOverride: { front: Uint8ClampedArray; back: Uint8ClampedArray } | null;
  clipRuntime: ClipRuntime;

  toast: string | null;
  curveModalNodeId: string | null;
  sketchModalOpts: any | null;
  paletteModalOpen: boolean;

  // Actions
  boot: () => Promise<void>;
  setActiveSection: (sec: AppSection) => void;
  updateStudioSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  showToast: (msg: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setLeftTab: (tab: "files" | "nodes") => void;
  toggleLeftDock: () => void;
  toggleRightDock: () => void;
  toggleTimeline: () => void;
  setComposerOpen: (open: boolean) => void;
  toggleComposer: () => void;
  setPaletteModalOpen: (open: boolean) => void;
  setCurveModalNodeId: (id: string | null) => void;
  setSketchModalOpts: (opts: any | null) => void;

  refreshTree: () => Promise<void>;
  refreshCards: () => Promise<void>;
  refreshAiConfig: () => Promise<void>;
  refreshShapes: () => Promise<void>;
  reloadGeneratedManifest: (opts?: { rebake?: boolean }) => Promise<void>;

  openFile: (relPath: string) => Promise<void>;
  closeTab: (relPath: string) => void;
  switchTab: (relPath: string) => void;
  createNewEffect: (preset: string, folder?: string, name?: string) => Promise<void>;
  createFolder: (parentPath?: string) => Promise<void>;
  renameEntry: (oldPath: string, newName: string) => Promise<void>;
  duplicateFile: (relPath: string) => Promise<void>;
  deleteEntry: (relPath: string) => Promise<void>;
  moveEntry: (fromPath: string, toFolder: string) => Promise<void>;
  saveActiveNow: () => Promise<void>;
  undo: () => void;
  redo: () => void;

  // Catalog & AI Asset Management
  hideCatalogNode: (key: string) => Promise<void>;
  restoreCatalogNodes: () => Promise<void>;
  deleteGeneratedAsset: (kind: string, id: string) => Promise<void>;
  deleteCustomPalette: (id: string) => Promise<void>;
  deleteCustomShape: (id: string) => Promise<void>;

  setSelection: (ids: string[]) => void;
  setActiveCompositeChildId: (childId: string | null) => void;
  mutateActiveFile: (mutator: (file: VfxFile) => void, opts?: { pushUndo?: boolean; rebake?: "full" | "preview" | "none" }) => void;
  updateNodeTransform: (nodeId: string, partialTf: Partial<LayerTransform>, commit?: boolean) => void;
  moveNode: (nodeId: string, x: number, y: number, commit?: boolean) => void;
  moveNodesBatch: (moves: Array<{ id: string; x: number; y: number }>, commit?: boolean) => void;
  connectWire: (fromId: string, port: string, toId: string) => boolean;
  removeWire: (wireId: string) => void;
  removeSelectedNodes: () => void;
  toggleBypass: (nodeId: string) => void;
  renameNode: (nodeId: string, newName: string) => void;
  duplicateNode: (nodeId: string) => void;
  mergeSelectedIntoComposite: (name?: string) => string | null;
  splitCompositeNode: (compositeId: string) => boolean;
  spawnNode: (kind: string, assetId: string | null, x?: number, y?: number) => string | null;
  autoLayoutNodes: () => void;
  updateStageSetting: (patch: Partial<VfxFile["stage"]>) => void;
  updateStageSize: (width: number, height: number, opts?: { rescaleNodes?: boolean }) => void;
  toggleWhitebox: () => void;

  setPlaying: (p: boolean) => void;
  setMuted: (m: boolean) => void;
  setCurrentFrame: (frame: number) => void;
  rebakeActive: () => void;
}

export const useStudioStore = create<StudioState>((set, get) => {
  const scheduleSave = (relPath: string) => {
    const prevT = saveTimers.get(relPath);
    if (prevT) clearTimeout(prevT);
    const t = setTimeout(async () => {
      saveTimers.delete(relPath);
      const tab = get().tabs.find(tb => tb.path === relPath);
      if (!tab) return;
      set(s => ({
        tabs: s.tabs.map(tb => (tb.path === relPath ? { ...tb, saveState: "saving" } : tb))
      }));
      try {
        await getHostBridge().writeFile(relPath, tab.file);
        set(s => ({
          tabs: s.tabs.map(tb => (tb.path === relPath ? { ...tb, dirty: false, saveState: "saved" } : tb))
        }));
      } catch (err: any) {
        set(s => ({
          tabs: s.tabs.map(tb => (tb.path === relPath ? { ...tb, saveState: "error" } : tb))
        }));
        console.error("[save] failed", err);
        get().showToast(i18n.t("store.toastSaveFailed"));
      }
    }, 520);
    saveTimers.set(relPath, t);
  };

  const hotLoadModules = async (manifestList: GeneratedEntry[], customPals: any[]) => {
    const bridge = getHostBridge();
    const extra = (
      await Promise.all(
        (manifestList || []).map(async entry => {
          if (!entry?.kind || !entry?.id) return null;
          const versionTag = entry.revertedAt || entry.createdAt || Date.now();
          const url = entry.url || bridge.resolveGeneratedModuleUrl(entry.kind, entry.id, versionTag);
          const cached = loadedMainModules.get(url);
          if (cached) {
            return {
              ...cached,
              hasBackup: Boolean(entry.hasBackup),
              ...(entry.stageWidth && !cached.stageWidth ? { stageWidth: entry.stageWidth, stageHeight: entry.stageHeight } : {})
            };
          }
          try {
            const mod = await import(/* @vite-ignore */ url);
            if (mod?.default?.id) {
              const asset = {
                ...mod.default,
                type: entry.kind,
                aiGenerated: true,
                hasBackup: Boolean(entry.hasBackup),
                ...(entry.stageWidth && !mod.default.stageWidth ? { stageWidth: entry.stageWidth, stageHeight: entry.stageHeight } : {})
              };
              loadedMainModules.set(url, asset);
              return asset;
            }
          } catch {}
          return null;
        })
      )
    ).filter(Boolean);
    return createRegistry(customPals, extra);
  };

  const rebakeActive = () => {
    const state = get();
    const tab = state.tabs.find(t => t.path === state.activePath);
    if (!tab) return;
    const reg = state.registry;
    const compiled = compileVfxFile(tab.file, reg);
    const renderProj = state.whitebox
      ? { ...compiled, layers: compiled.layers.map((l: any) => ({ ...l, paletteId: "mono", elementId: null })) }
      : compiled;

    const jobId = workerJobSeq++;
    latestBakeJobId = jobId;

    const applyResult = (render: any, baked: any) => {
      if (jobId !== latestBakeJobId) return;
      const f = Math.min(get().currentFrame, Math.max(0, render.frameCount - 1));
      const frameTele = (render.telemetry || []).filter((t: any) => t.frame === f);
      set(s => ({
        currentFrame: f,
        previewOverride: null,
        clipRuntime: {
          frame: f,
          version: s.clipRuntime.version + 1,
          render,
          baked,
          layerBoundsById: buildBoundsById(frameTele)
        }
      }));
    };

    const applySyncFallback = () => {
      if (jobId !== latestBakeJobId) return;
      const render = renderClip(renderProj, reg);
      const baked = bakeClipAudio(render, compiled, reg);
      applyResult(render, baked);
    };

    const worker = ensureWorker();
    if (!worker) {
      applySyncFallback();
      return;
    }

    const bridge = getHostBridge();
    const workerModules = (state.generatedManifest || []).map(g => ({
      kind: g.kind,
      id: g.id,
      url: g.url || bridge.resolveGeneratedModuleUrl(g.kind, g.id, g.revertedAt || g.createdAt || "1"),
      ...(g.stageWidth ? { stageWidth: g.stageWidth, stageHeight: g.stageHeight } : {})
    }));
    // Clear superseded pending jobs immediately since only latestBakeJobId can ever commit
    pendingWorkerJobs.clear();
    pendingWorkerJobs.set(jobId, { apply: applyResult, fallback: applySyncFallback });
    worker.postMessage({
      jobId,
      nodeId: "__file_stage__",
      project: compiled,
      renderProject: renderProj,
      customPalettes: state.customPalettes,
      generatedModules: workerModules,
      bakeAudio: true
    });
  };

  const previewSingleFrame = () => {
    const state = get();
    const tab = state.tabs.find(t => t.path === state.activePath);
    if (!tab) return;
    const compiled = compileVfxFile(tab.file, state.registry);
    const renderProj = state.whitebox
      ? { ...compiled, layers: compiled.layers.map((l: any) => ({ ...l, paletteId: "mono", elementId: null })) }
      : compiled;
    const single = renderSingleFramePreview(renderProj, state.registry, state.currentFrame, singleFrameCache);
    set(s => ({
      previewOverride: { front: single.front, back: single.back },
      clipRuntime: {
        ...s.clipRuntime,
        layerBoundsById: (single.layerBoundsById || {}) as Record<string, LayerBounds>
      }
    }));
  };

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let undoInFlightSnapshot: string | null = null;

  return {
    booted: false,
    activeSection: "workbench",
    workspaceMode: "2d",
    leftDockOpen: true,
    leftTab: "files",
    rightDockOpen: true,
    timelineOpen: false,
    composerOpen: true,

    studioSettings: { ...DEFAULT_SETTINGS },
    entries: [],
    templates: [],
    hiddenNodes: [],
    customPalettes: [],
    customShapes: [],
    generatedManifest: [],
    cards: [],
    aiConfig: null,
    registry: createRegistry([]),

    tabs: [],
    activePath: null,
    selectedNodeIds: [],
    activeCompositeChildId: null,

    playing: false,
    muted: false,
    whitebox: false,
    currentFrame: 6,
    previewOverride: null,
    clipRuntime: { frame: 0, version: 0, render: null, baked: null, layerBoundsById: {} },

    toast: null,
    curveModalNodeId: null,
    sketchModalOpts: null,
    paletteModalOpen: false,

    setActiveSection(sec) {
      set({ activeSection: sec, playing: sec === "workbench" ? get().playing : false });
    },

    async updateStudioSettings(patch) {
      const next: StudioSettings = { ...get().studioSettings, ...patch };
      applyThemeToDom(next.theme);
      set({ studioSettings: next });
      try {
        const bridge = getHostBridge();
        if (bridge.saveSettings) {
          const saved = await bridge.saveSettings(next);
          applyThemeToDom(saved.theme);
          set({ studioSettings: saved });
        }
      } catch (err: any) {
        console.error("[settings] save failed", err);
        get().showToast(i18n.t("store.toastSaveSettingsFailed"));
      }
    },

    showToast(msg) {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toast: msg });
      toastTimer = setTimeout(() => set({ toast: null }), 2600);
    },

    setWorkspaceMode(mode) {
      set({ workspaceMode: mode });
      const active = get().tabs.find(t => t.path === get().activePath);
      if (active) {
        get().mutateActiveFile(
          f => {
            f.pipeline = mode === "3d" ? "mc3d" : "pixel";
            f.stage = { ...(f.stage || {}), viewMode: mode };
          },
          { pushUndo: false, rebake: "none" }
        );
      }
    },

    setLeftTab: tab => set({ leftTab: tab }),
    toggleLeftDock: () => set(s => ({ leftDockOpen: !s.leftDockOpen })),
    toggleRightDock: () => set(s => ({ rightDockOpen: !s.rightDockOpen })),
    toggleTimeline: () => set(s => ({ timelineOpen: !s.timelineOpen })),
    setComposerOpen: open => set({ composerOpen: open }),
    toggleComposer: () => set(s => ({ composerOpen: !s.composerOpen })),
    setPaletteModalOpen: open => set({ paletteModalOpen: open }),
    setCurveModalNodeId: id => set({ curveModalNodeId: id }),
    setSketchModalOpts: opts => set({ sketchModalOpts: opts }),

    async boot() {
      const bridge = getHostBridge();
      const [entries, templates, catalog, shapes, genList, aiCfg, cards, settings] = await Promise.all([
        bridge.fetchTree().catch(() => []),
        bridge.fetchTemplates().catch(() => []),
        bridge.fetchCatalog().catch(() => ({ hidden: [], customPalettes: [] })),
        bridge.fetchShapes().catch(() => []),
        bridge.fetchGeneratedManifest().catch(() => []),
        bridge.fetchAiConfig().catch(() => null),
        bridge.listCards ? bridge.listCards().catch(() => []) : Promise.resolve([]),
        bridge.fetchSettings ? bridge.fetchSettings().catch(() => ({ ...DEFAULT_SETTINGS })) : Promise.resolve({ ...DEFAULT_SETTINGS })
      ]);
      const resolvedSettings: StudioSettings = {
        theme: settings?.theme === "light" ? "light" : "dark",
        exportDir: settings?.exportDir || "",
        alsoBrowserDownload: settings?.alsoBrowserDownload !== false
      };
      applyThemeToDom(resolvedSettings.theme);

      const reg = await hotLoadModules(genList, catalog.customPalettes || []);
      set({
        booted: true,
        activeSection: "workbench",
        studioSettings: resolvedSettings,
        entries,
        templates,
        hiddenNodes: catalog.hidden || [],
        customPalettes: catalog.customPalettes || [],
        customShapes: shapes || [],
        generatedManifest: genList || [],
        aiConfig: aiCfg,
        cards: cards || [],
        registry: reg
      });

      // Open initial file automatically so user lands directly in a ready-to-edit Workbench
      if (!get().activePath) {
        const allFiles = flattenFsFiles(entries);
        const preferred2d = allFiles.find(f => (f as any).pipeline !== "mc3d") || allFiles[0];
        if (preferred2d) {
          await get().openFile(preferred2d.path).catch(() => {});
        } else {
          await get().createNewEffect("curve", "", i18n.t("store.defaultPixelSlash")).catch(() => {});
        }
      }
    },

    async refreshTree() {
      const entries = await getHostBridge().fetchTree();
      set({ entries });
    },

    async refreshCards() {
      const b = getHostBridge();
      if (!b.listCards) return;
      const cards = await b.listCards().catch(() => []);
      set({ cards });
    },

    async refreshAiConfig() {
      const aiConfig = await getHostBridge().fetchAiConfig().catch(() => null);
      set({ aiConfig });
    },

    async refreshShapes() {
      const customShapes = await getHostBridge().fetchShapes().catch(() => []);
      set({ customShapes });
    },

    async reloadGeneratedManifest(opts) {
      const genList = await getHostBridge().fetchGeneratedManifest();
      const reg = await hotLoadModules(genList, get().customPalettes);
      singleFrameCache.clear();
      set({ generatedManifest: genList, registry: reg });
      if (opts?.rebake !== false) {
        rebakeActive();
      }
    },

    async openFile(relPath) {
      const existing = get().tabs.find(t => t.path === relPath);
      if (existing) {
        get().switchTab(relPath);
        return;
      }
      const raw = (await getHostBridge().readFile(relPath)) as VfxFile;
      const mode: WorkspaceMode = raw.pipeline === "mc3d" || raw.stage?.viewMode === "3d" ? "3d" : "2d";
      const tab: OpenTab = {
        path: relPath,
        file: raw,
        dirty: false,
        saveState: "saved",
        undoStack: [],
        redoStack: []
      };
      const layerNodes = (raw.graph?.nodes || []).filter(n => LAYER_NODE_TYPES.has(n.type));
      const firstNode = layerNodes[0]?.id || raw.graph?.nodes?.[0]?.id;
      set(s => ({
        tabs: [...s.tabs, tab],
        activePath: relPath,
        activeSection: "workbench",
        workspaceMode: mode,
        timelineOpen: layerNodes.length >= 2,
        selectedNodeIds: firstNode ? [firstNode] : [],
        activeCompositeChildId: null,
        currentFrame: raw.stage?.triggerFrame ?? 6
      }));
      rebakeActive();
      if (typeof window !== "undefined") {
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("vfx-fit-canvas")));
      }
    },

    switchTab(relPath) {
      const tab = get().tabs.find(t => t.path === relPath);
      if (!tab) return;
      const mode: WorkspaceMode = tab.file.pipeline === "mc3d" || tab.file.stage?.viewMode === "3d" ? "3d" : "2d";
      const layerNodes = (tab.file.graph?.nodes || []).filter(n => LAYER_NODE_TYPES.has(n.type));
      const firstNode = layerNodes[0]?.id || tab.file.graph?.nodes?.[0]?.id;
      set({
        activePath: relPath,
        workspaceMode: mode,
        timelineOpen: layerNodes.length >= 2,
        selectedNodeIds: firstNode ? [firstNode] : [],
        activeCompositeChildId: null,
        previewOverride: null
      });
      rebakeActive();
      if (typeof window !== "undefined") {
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("vfx-fit-canvas")));
      }
    },

    closeTab(relPath) {
      const s = get();
      const nextTabs = s.tabs.filter(t => t.path !== relPath);
      const nextActive = s.activePath === relPath ? (nextTabs[nextTabs.length - 1]?.path || null) : s.activePath;
      set({ tabs: nextTabs, activePath: nextActive, activeCompositeChildId: null });
      if (nextActive) rebakeActive();
    },

    async createNewEffect(preset, folder = "", name) {
      const label = name || (preset === "blank" ? i18n.t("store.blankEffect") : i18n.t("store.newEffect"));
      const fileObj = createVfxFile(preset, {
        name: label,
        pipeline: get().workspaceMode === "3d" && preset.startsWith("mc3d") ? "mc3d" : (preset.startsWith("mc3d") ? "mc3d" : "pixel")
      });
      const safe = fileObj.name.replace(/[\\/:*?"<>|]/g, "_");
      let rel = folder ? `${folder}/${safe}.vfx.json` : `${safe}.vfx.json`;
      try {
        await getHostBridge().writeFile(rel, fileObj);
      } catch {
        rel = folder ? `${folder}/${safe}_${Date.now().toString(36)}.vfx.json` : `${safe}_${Date.now().toString(36)}.vfx.json`;
        await getHostBridge().writeFile(rel, fileObj);
      }
      await get().refreshTree();
      await get().openFile(rel);
    },

    async createFolder(parentPath = "") {
      const raw = window.prompt(i18n.t("store.promptNewFolder"), i18n.t("store.newFolderDefault"));
      if (!raw?.trim()) return;
      const clean = raw.trim().replace(/[\\/:*?"<>|]/g, "_");
      const target = parentPath ? `${parentPath}/${clean}` : clean;
      await getHostBridge().mkdir(target);
      await get().refreshTree();
      get().showToast(i18n.t("store.toastFolderCreated", { name: clean }));
    },

    async renameEntry(oldPath, newName) {
      const clean = newName.trim().replace(/[\\/:*?"<>|]/g, "_");
      if (!clean) return;
      const isVfx = oldPath.endsWith(".vfx.json");
      const parent = oldPath.includes("/") ? oldPath.slice(0, oldPath.lastIndexOf("/")) : "";
      const targetName = isVfx ? (clean.endsWith(".vfx.json") ? clean : `${clean}.vfx.json`) : clean;
      const newPath = parent ? `${parent}/${targetName}` : targetName;
      if (newPath === oldPath) return;

      await getHostBridge().moveEntry(oldPath, newPath);
      if (isVfx) {
        try {
          const data = (await getHostBridge().readFile(newPath)) as VfxFile;
          data.name = clean.replace(/\.vfx\.json$/i, "");
          await getHostBridge().writeFile(newPath, data);
        } catch {}
      }
      set(s => ({
        tabs: s.tabs.map(t => {
          if (t.path === oldPath) {
            return { ...t, path: newPath, file: { ...t.file, name: clean.replace(/\.vfx\.json$/i, "") } };
          }
          if (!isVfx && t.path.startsWith(`${oldPath}/`)) {
            return { ...t, path: `${newPath}${t.path.slice(oldPath.length)}` };
          }
          return t;
        }),
        activePath:
          s.activePath === oldPath
            ? newPath
            : !isVfx && s.activePath?.startsWith(`${oldPath}/`)
              ? `${newPath}${s.activePath.slice(oldPath.length)}`
              : s.activePath
      }));
      await get().refreshTree();
      get().showToast(i18n.t("store.toastRenamed", { name: clean.replace(/\.vfx\.json$/i, "") }));
    },

    async duplicateFile(relPath) {
      const data = (await getHostBridge().readFile(relPath)) as VfxFile;
      const copy = structuredClone(data);
      const baseName = `${copy.name || i18n.t("store.effectDefaultName")}${i18n.t("store.copySuffix")}`;
      copy.name = baseName;
      copy.id = nextUid("vfx");
      const parent = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      const safe = baseName.replace(/[\\/:*?"<>|]/g, "_");
      const nextRel = parent
        ? `${parent}/${safe}_${Date.now().toString(36).slice(-4)}.vfx.json`
        : `${safe}_${Date.now().toString(36).slice(-4)}.vfx.json`;
      await getHostBridge().writeFile(nextRel, copy);
      await get().refreshTree();
      await get().openFile(nextRel);
      get().showToast(i18n.t("store.toastCopied", { name: baseName }));
    },

    async deleteEntry(relPath) {
      await getHostBridge().deleteEntry(relPath);
      const s = get();
      const nextTabs = s.tabs.filter(t => t.path !== relPath && !t.path.startsWith(`${relPath}/`));
      const nextActive =
        s.activePath === relPath || s.activePath?.startsWith(`${relPath}/`)
          ? nextTabs[nextTabs.length - 1]?.path || null
          : s.activePath;
      set({ tabs: nextTabs, activePath: nextActive });
      await get().refreshTree();
      if (nextActive) rebakeActive();
      get().showToast(i18n.t("store.toastDeleted", { path: relPath }));
    },

    async moveEntry(fromPath, toFolder) {
      if (!fromPath || fromPath === toFolder || toFolder.startsWith(`${fromPath}/`)) return;
      const baseName = fromPath.includes("/") ? fromPath.slice(fromPath.lastIndexOf("/") + 1) : fromPath;
      const toPath = toFolder ? `${toFolder}/${baseName}` : baseName;
      if (toPath === fromPath) return;
      await getHostBridge().moveEntry(fromPath, toPath);
      set(s => ({
        tabs: s.tabs.map(t => {
          if (t.path === fromPath) return { ...t, path: toPath };
          if (t.path.startsWith(`${fromPath}/`)) return { ...t, path: `${toPath}${t.path.slice(fromPath.length)}` };
          return t;
        }),
        activePath:
          s.activePath === fromPath
            ? toPath
            : s.activePath?.startsWith(`${fromPath}/`)
              ? `${toPath}${s.activePath.slice(fromPath.length)}`
              : s.activePath
      }));
      await get().refreshTree();
      get().showToast(i18n.t("store.toastMoved", { folder: toFolder || i18n.t("store.rootFolder") }));
    },

    async saveActiveNow() {
      const tab = get().tabs.find(t => t.path === get().activePath);
      if (!tab) return;
      set(s => ({
        tabs: s.tabs.map(tb => (tb.path === tab.path ? { ...tb, saveState: "saving" } : tb))
      }));
      await getHostBridge().writeFile(tab.path, tab.file);
      set(s => ({
        tabs: s.tabs.map(tb => (tb.path === tab.path ? { ...tb, dirty: false, saveState: "saved" } : tb))
      }));
      get().showToast(i18n.t("store.toastSavedFile", { name: tab.file.name }));
    },

    async hideCatalogNode(key) {
      const hidden = Array.from(new Set([...get().hiddenNodes, key]));
      await getHostBridge().saveCatalog({ hidden, customPalettes: get().customPalettes });
      set({ hiddenNodes: hidden });
      get().showToast(i18n.t("store.toastHiddenFromDock"));
    },

    async restoreCatalogNodes() {
      await getHostBridge().saveCatalog({ hidden: [], customPalettes: get().customPalettes });
      set({ hiddenNodes: [] });
      get().showToast(i18n.t("store.toastRestoredAllNodes"));
    },

    async deleteGeneratedAsset(kind, id) {
      await getHostBridge().deleteGeneratedAsset(kind, id);
      await get().reloadGeneratedManifest();
      get().showToast(i18n.t("store.toastDeletedAiAsset", { id }));
    },

    async deleteCustomPalette(id) {
      const nextPals = get().customPalettes.filter((p: any) => p.id !== id);
      await getHostBridge().saveCatalog({ hidden: get().hiddenNodes, customPalettes: nextPals });
      set({ customPalettes: nextPals });
      await get().reloadGeneratedManifest();
      get().showToast(i18n.t("store.toastDeletedCustomPalette"));
    },

    async deleteCustomShape(id) {
      const res = await getHostBridge().deleteShape(id);
      set({ customShapes: res.shapes || [] });
      get().showToast(i18n.t("store.toastDeletedCustomShape"));
    },

    undo() {
      const tab = get().tabs.find(t => t.path === get().activePath);
      if (!tab || !tab.undoStack.length) return;
      const snap = tab.undoStack[tab.undoStack.length - 1];
      const redoSnap = JSON.stringify(tab.file);
      const parsed = JSON.parse(snap);
      set(s => ({
        tabs: s.tabs.map(tb =>
          tb.path === tab.path
            ? {
                ...tb,
                file: parsed,
                dirty: true,
                saveState: "dirty",
                undoStack: tb.undoStack.slice(0, -1),
                redoStack: [...tb.redoStack, redoSnap]
              }
            : tb
        )
      }));
      scheduleSave(tab.path);
      rebakeActive();
    },

    redo() {
      const tab = get().tabs.find(t => t.path === get().activePath);
      if (!tab || !tab.redoStack.length) return;
      const snap = tab.redoStack[tab.redoStack.length - 1];
      const undoSnap = JSON.stringify(tab.file);
      const parsed = JSON.parse(snap);
      set(s => ({
        tabs: s.tabs.map(tb =>
          tb.path === tab.path
            ? {
                ...tb,
                file: parsed,
                dirty: true,
                saveState: "dirty",
                undoStack: [...tb.undoStack, undoSnap],
                redoStack: tb.redoStack.slice(0, -1)
              }
            : tb
        )
      }));
      scheduleSave(tab.path);
      rebakeActive();
    },

    setSelection: ids => set({ selectedNodeIds: ids, activeCompositeChildId: null }),
    setActiveCompositeChildId: childId => set({ activeCompositeChildId: childId }),

    mutateActiveFile(mutator, { pushUndo = true, rebake = "full" } = {}) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      if (!tab) return;
      const prevJson = pushUndo ? JSON.stringify(tab.file) : null;
      const nextFile: VfxFile = structuredClone(tab.file);
      mutator(nextFile);
      set(st => ({
        tabs: st.tabs.map(tb =>
          tb.path === tab.path
            ? {
                ...tb,
                file: nextFile,
                dirty: true,
                saveState: "dirty",
                undoStack: prevJson ? [...tb.undoStack.slice(-(MAX_UNDO - 1)), prevJson] : tb.undoStack,
                redoStack: prevJson ? [] : tb.redoStack
              }
            : tb
        )
      }));
      if (rebake === "full") {
        singleFrameCache.clear();
        scheduleSave(tab.path);
        rebakeActive();
      } else if (rebake === "preview") {
        previewSingleFrame();
      } else if (pushUndo) {
        scheduleSave(tab.path);
      }
    },

    updateNodeTransform(nodeId, partialTf, commit = false) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      if (!tab) return;
      if (!commit && undoInFlightSnapshot === null) {
        undoInFlightSnapshot = JSON.stringify(tab.file);
      }
      const nextFile: VfxFile = structuredClone(tab.file);
      const found = findNodeOrChild(nextFile.graph.nodes, nodeId);
      if (!found) return;
      const { node } = found;
      const curTf = normalizeTransform(node.data?.transform, node.data);
      node.data = {
        ...(node.data || {}),
        transform: { ...curTf, ...partialTf }
      };
      if (node.type === "body") {
        node.data.offsetX = node.data.transform.x;
        node.data.offsetY = node.data.transform.y;
        node.data.scale = node.data.transform.scaleX;
      }

      if (commit) {
        const snap = undoInFlightSnapshot;
        undoInFlightSnapshot = null;
        set(st => ({
          tabs: st.tabs.map(tb =>
            tb.path === tab.path
              ? {
                  ...tb,
                  file: nextFile,
                  dirty: true,
                  saveState: "dirty",
                  undoStack: snap ? [...tb.undoStack.slice(-(MAX_UNDO - 1)), snap] : tb.undoStack,
                  redoStack: []
                }
              : tb
          )
        }));
        singleFrameCache.clear();
        scheduleSave(tab.path);
        rebakeActive();
      } else {
        set(st => ({
          tabs: st.tabs.map(tb => (tb.path === tab.path ? { ...tb, file: nextFile, dirty: true, saveState: "dirty" } : tb))
        }));
        previewSingleFrame();
      }
    },

    moveNode(nodeId, x, y, commit = false) {
      get().moveNodesBatch([{ id: nodeId, x, y }], commit);
    },

    moveNodesBatch(moves, commit = false) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      if (!tab || !moves.length) return;
      if (!commit && undoInFlightSnapshot === null) {
        undoInFlightSnapshot = JSON.stringify(tab.file);
      }
      const nextFile: VfxFile = structuredClone(tab.file);
      for (const m of moves) {
        const node = nextFile.graph.nodes.find(n => n.id === m.id);
        if (node) {
          node.x = Math.round(m.x);
          node.y = Math.round(m.y);
        }
      }
      if (commit) {
        const snap = undoInFlightSnapshot;
        undoInFlightSnapshot = null;
        set(st => ({
          tabs: st.tabs.map(tb =>
            tb.path === tab.path
              ? {
                  ...tb,
                  file: nextFile,
                  dirty: true,
                  saveState: "dirty",
                  undoStack: snap ? [...tb.undoStack.slice(-(MAX_UNDO - 1)), snap] : tb.undoStack,
                  redoStack: []
                }
              : tb
          )
        }));
        scheduleSave(tab.path);
      } else {
        set(st => ({
          tabs: st.tabs.map(tb => (tb.path === tab.path ? { ...tb, file: nextFile } : tb))
        }));
      }
    },

    connectWire(fromId, port, toId) {
      if (fromId === toId) return false;
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      if (!tab) return false;
      const fromNode = tab.file.graph.nodes.find(n => n.id === fromId);
      const toNode = tab.file.graph.nodes.find(n => n.id === toId);
      if (!fromNode || !toNode) return false;

      const resolvedPort = port === "auto" ? inferAutoWirePort(fromNode.type, toNode.type, s.workspaceMode) : port;
      if (!resolvedPort) return false;
      if (tab.file.graph.wires.some(w => w.from === fromId && w.to === toId && w.port === resolvedPort)) return false;

      get().mutateActiveFile(f => {
        if (["texture", "palette", "element", "shader"].includes(resolvedPort)) {
          f.graph.wires = f.graph.wires.filter(w => !(w.to === toId && w.port === resolvedPort));
        }
        f.graph.wires.push({ id: nextUid("w"), from: fromId, to: toId, port: resolvedPort });
      });
      return true;
    },

    removeWire(wireId) {
      get().mutateActiveFile(f => {
        f.graph.wires = f.graph.wires.filter(w => w.id !== wireId);
      });
    },

    removeSelectedNodes() {
      const sel = new Set(get().selectedNodeIds);
      if (!sel.size) return;
      get().mutateActiveFile(f => {
        f.graph.nodes = f.graph.nodes.filter(n => !sel.has(n.id));
        f.graph.wires = f.graph.wires.filter(w => !sel.has(w.from) && !sel.has(w.to));
      });
      set({ selectedNodeIds: [], activeCompositeChildId: null });
    },

    toggleBypass(nodeId) {
      get().mutateActiveFile(f => {
        const found = findNodeOrChild(f.graph.nodes, nodeId);
        if (found) found.node.bypass = !found.node.bypass;
      });
    },

    renameNode(nodeId, newName) {
      const clean = newName.trim();
      if (!clean) return;
      get().mutateActiveFile(
        f => {
          const found = findNodeOrChild(f.graph.nodes, nodeId);
          if (found) found.node.data = { ...(found.node.data || {}), name: clean };
        },
        { pushUndo: true, rebake: "none" }
      );
    },

    duplicateNode(nodeId) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      const orig = tab?.file.graph.nodes.find(n => n.id === nodeId);
      if (!orig || !tab) return;
      const copy: VfxNode = structuredClone(orig);
      copy.id = nextUid(orig.type.slice(0, 4));
      const pos = findSmartNodePosition(tab.file.graph.nodes, tab.file.graph.wires, orig.type, {
        workspaceMode: s.workspaceMode,
        preferredX: orig.x,
        preferredY: orig.y + 128
      });
      copy.x = pos.x;
      copy.y = pos.y;
      if (copy.data?.name) copy.data.name = `${copy.data.name}${i18n.t("store.copySuffix")}`;
      if (copy.type === "composite" && Array.isArray(copy.data?.children)) {
        copy.data.children = copy.data.children.map((ch: VfxNode) => ({ ...ch, id: nextUid(ch.type.slice(0, 4)) }));
      }
      get().mutateActiveFile(f => {
        f.graph.nodes.push(copy);
      });
      set({ selectedNodeIds: [copy.id], activeCompositeChildId: null });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("vfx-focus-node", { detail: { id: copy.id, x: copy.x, y: copy.y, center: true } }));
      }
    },

    mergeSelectedIntoComposite(name) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      if (!tab) return null;
      const selSet = new Set(s.selectedNodeIds);
      const selectedLayers = tab.file.graph.nodes.filter(n => selSet.has(n.id) && LAYER_NODE_TYPES.has(n.type));
      if (selectedLayers.length < 2) {
        s.showToast(i18n.t("store.mergeSelectHint"));
        return null;
      }

      // Flatten nested composites cleanly so children remain 1-level deep
      const childNodes: VfxNode[] = [];
      let sumX = 0;
      let sumY = 0;
      for (const n of selectedLayers) {
        sumX += n.x;
        sumY += n.y;
        if (n.type === "composite" && Array.isArray(n.data?.children)) {
          for (const sub of n.data.children) childNodes.push(structuredClone(sub));
        } else {
          childNodes.push(structuredClone(n));
        }
      }

      const compId = nextUid("comp");
      const compNode: VfxNode = {
        id: compId,
        type: "composite",
        x: Math.round(sumX / selectedLayers.length),
        y: Math.round(sumY / selectedLayers.length),
        bypass: false,
        data: {
          name: name?.trim() || i18n.t("store.compositeName", { count: childNodes.length }),
          transform: { ...DEFAULT_TRANSFORM },
          children: childNodes
        }
      };

      const selectedIds = new Set(selectedLayers.map(n => n.id));
      get().mutateActiveFile(f => {
        // Collect deduplicated incoming modifier wires into the new composite node
        const seenPortFrom = new Set<string>();
        const inheritedWires = [];
        for (const w of f.graph.wires) {
          if (selectedIds.has(w.to) && !selectedIds.has(w.from)) {
            const singleSlot = ["palette", "element", "texture", "shader"].includes(w.port);
            const dedupeKey = singleSlot ? w.port : `${w.port}:${w.from}`;
            if (!seenPortFrom.has(dedupeKey)) {
              seenPortFrom.add(dedupeKey);
              inheritedWires.push({ id: nextUid("w"), from: w.from, to: compId, port: w.port });
            }
          }
        }
        f.graph.nodes = f.graph.nodes.filter(n => !selectedIds.has(n.id));
        f.graph.nodes.push(compNode);
        f.graph.wires = f.graph.wires.filter(w => !selectedIds.has(w.from) && !selectedIds.has(w.to));
        f.graph.wires.push(...inheritedWires);
      });

      set({ selectedNodeIds: [compId], activeCompositeChildId: null });
      get().showToast(i18n.t("store.toastMerged", { count: childNodes.length }));
      return compId;
    },

    splitCompositeNode(compositeId) {
      const s = get();
      const tab = s.tabs.find(t => t.path === s.activePath);
      const comp = tab?.file.graph.nodes.find(n => n.id === compositeId && n.type === "composite");
      if (!comp || !Array.isArray(comp.data?.children) || !comp.data.children.length) return false;

      const spawnedIds: string[] = [];
      get().mutateActiveFile(f => {
        const target = f.graph.nodes.find(n => n.id === compositeId);
        if (!target || !Array.isArray(target.data?.children)) return;
        const incoming = f.graph.wires.filter(w => w.to === compositeId);
        const children = target.data.children as VfxNode[];
        const parentTf = normalizeTransform(target.data?.transform, target.data);
        const remainingNodes = f.graph.nodes.filter(n => n.id !== compositeId);
        const restored: VfxNode[] = [];
        for (let idx = 0; idx < children.length; idx++) {
          const ch = children[idx];
          const clone = structuredClone(ch);
          clone.id = clone.id || nextUid(clone.type.slice(0, 4));
          const slot = findSmartNodePosition(
            [...remainingNodes, ...restored],
            f.graph.wires,
            clone.type,
            { workspaceMode: s.workspaceMode, preferredX: target.x, preferredY: target.y + idx * 126 }
          );
          clone.x = slot.x;
          clone.y = slot.y;
          // Preserve parent offset cleanly if parent was moved
          if (parentTf.x !== 0 || parentTf.y !== 0) {
            const ctf = normalizeTransform(clone.data?.transform, clone.data);
            clone.data = {
              ...(clone.data || {}),
              transform: { ...ctf, x: Math.round(ctf.x + parentTf.x), y: Math.round(ctf.y + parentTf.y) }
            };
          }
          spawnedIds.push(clone.id);
          restored.push(clone);
        }

        f.graph.nodes = [...remainingNodes, ...restored];
        f.graph.wires = f.graph.wires.filter(w => w.from !== compositeId && w.to !== compositeId);
        for (const rn of restored) {
          for (const w of incoming) {
            f.graph.wires.push({ id: nextUid("w"), from: w.from, to: rn.id, port: w.port });
          }
        }
      });

      set({ selectedNodeIds: spawnedIds, activeCompositeChildId: null });
      if (spawnedIds.length && typeof window !== "undefined") {
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("vfx-auto-focus")));
      }
      get().showToast(i18n.t("store.toastSplit", { count: spawnedIds.length }));
      return true;
    },

    spawnNode(kind, assetId, x, y) {
      const s = get();
      if (!PIXEL_NODE_TYPES.has(kind)) return null;
      if (s.workspaceMode === "2d" && MC_NODE_TYPES.has(kind)) {
        s.showToast(i18n.t("store.need3dModeHint"));
        return null;
      }
      const tab = s.tabs.find(t => t.path === s.activePath);
      const useAutoPos = x === undefined || y === undefined;
      const pos = useAutoPos
        ? findSmartNodePosition(tab?.file.graph.nodes || [], tab?.file.graph.wires || [], kind, {
            workspaceMode: s.workspaceMode
          })
        : { x: Math.round(x), y: Math.round(y) };
      const nx = pos.x;
      const ny = pos.y;

      const id = nextUid(kind.slice(0, 4));
      let node: VfxNode;
      if (kind === "ribbon" || kind === "curve") {
        node = makeDefaultRibbonNode(id, nx, ny, i18n.t("store.nodeRibbonDefault")) as VfxNode;
      } else if (kind === "projectile") {
        node = makeDefaultProjectileNode(id, nx, ny, i18n.t("store.nodeProjectileDefault")) as VfxNode;
      } else if (kind === "beam") {
        node = makeDefaultBeamNode(id, nx, ny, i18n.t("store.nodeBeamDefault")) as VfxNode;
      } else if (kind === "emitter") {
        node = makeDefaultEmitterNode(id, nx, ny, i18n.t("store.nodeEmitterDefault")) as VfxNode;
      } else if (kind === "custom_shape") {
        const shape = s.customShapes.find((sh: any) => sh.id === assetId);
        node = {
          id,
          type: "custom_shape",
          x: nx,
          y: ny,
          bypass: false,
          data: {
            name: shape?.name || i18n.t("store.customShapeDefault"),
            shapeId: shape?.id || assetId || null,
            curves: shape?.curves ? structuredClone(shape.curves) : [],
            fps: shape?.fps || 24,
            frameCount: shape?.frameCount || 24,
            transform: { ...DEFAULT_TRANSFORM }
          }
        };
      } else if (kind === "mc_shader") {
        node = makeDefaultMcShaderNode(id, assetId || "mc_energy_mesh", nx, ny) as VfxNode;
      } else if (kind === "mc_postfx") {
        node = makeDefaultMcPostFxNode(id, assetId || "mc_bloom", nx, ny) as VfxNode;
      } else {
        const def = assetId ? s.registry.get(kind, assetId) : null;
        const params: Record<string, any> = {};
        if (kind === "trait" && def?.params) {
          for (const [k, sp] of Object.entries<any>(def.params)) params[k] = sp.value;
        }
        node = {
          id,
          type: kind,
          x: nx,
          y: ny,
          bypass: false,
          data: {
            ...(assetId ? { assetId } : {}),
            ...(def?.name ? { name: def.name } : {}),
            ...(Object.keys(params).length ? { params } : {}),
            ...(kind === "body" ? { frameStart: 0, transform: { ...DEFAULT_TRANSFORM } } : {})
          }
        };
      }
      get().mutateActiveFile(f => {
        f.graph.nodes.push(node);
      });
      set({ selectedNodeIds: [id], activeCompositeChildId: null });
      if (useAutoPos && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("vfx-focus-node", { detail: { id, x: nx, y: ny, center: true } }));
      }
      return id;
    },

    autoLayoutNodes() {
      const wsMode = get().workspaceMode;
      let layoutBounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
      get().mutateActiveFile(
        f => {
          const { positions, bounds } = computeDenseAutoLayout(f.graph.nodes, f.graph.wires, { workspaceMode: wsMode });
          layoutBounds = bounds;
          for (const n of f.graph.nodes) {
            const p = positions.get(n.id);
            if (p) {
              n.x = p.x;
              n.y = p.y;
            }
          }
        },
        { pushUndo: true, rebake: "none" }
      );
      if (layoutBounds && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("vfx-fit-canvas", { detail: { bounds: layoutBounds } }));
      }
      get().showToast(i18n.t("store.toastAutoLayout"));
    },

    updateStageSetting(patch) {
      get().mutateActiveFile(
        f => {
          f.stage = { ...(f.stage || {}), ...patch };
        },
        { pushUndo: false, rebake: "none" }
      );
    },

    updateStageSize(width, height, opts = {}) {
      const next = normalizeStageSize({ width, height });
      const rescaleNodes = Boolean(opts?.rescaleNodes);
      get().mutateActiveFile(
        f => {
          const prev = normalizeStageSize(f.stage);
          f.stage = { ...(f.stage || {}), width: next.width, height: next.height };
          if (rescaleNodes && (prev.width !== next.width || prev.height !== next.height)) {
            const sx = next.width / Math.max(1, prev.width);
            const sy = next.height / Math.max(1, prev.height);
            const rescaleLayer = (node: VfxNode) => {
              if (!LAYER_NODE_TYPES.has(node.type)) return;
              const cur = normalizeTransform(node.data?.transform, node.data, prev.width, prev.height);
              node.data = {
                ...(node.data || {}),
                transform: {
                  ...cur,
                  x: Number((cur.x * sx).toFixed(2)),
                  y: Number((cur.y * sy).toFixed(2)),
                  scaleX: Number(Math.max(0.08, Math.min(4.0, cur.scaleX * sx)).toFixed(3)),
                  scaleY: Number(Math.max(0.08, Math.min(4.0, cur.scaleY * sy)).toFixed(3))
                }
              };
            };
            for (const n of f.graph.nodes || []) {
              rescaleLayer(n);
            }
          }
        },
        { pushUndo: true, rebake: "full" }
      );
      get().showToast(i18n.t("store.toastCanvasSize", { width: next.width, height: next.height }));
    },

    toggleWhitebox() {
      set(s => ({ whitebox: !s.whitebox }));
      singleFrameCache.clear();
      rebakeActive();
    },

    setPlaying: p => set({ playing: p }),
    setMuted: m => set({ muted: m }),

    setCurrentFrame(frame) {
      const st = get();
      const rt = st.clipRuntime;
      const tab = st.tabs.find(t => t.path === st.activePath);
      const n = Math.max(rt.render?.frameCount || 0, tab?.file?.playback?.frames || 20);
      const clamped = Math.max(0, Math.min(n - 1, frame));
      const frameTele = (rt.render?.telemetry || []).filter((t: any) => t.frame === clamped);
      set({
        currentFrame: clamped,
        previewOverride: null,
        clipRuntime: {
          ...rt,
          frame: clamped,
          layerBoundsById: buildBoundsById(frameTele)
        }
      });
    },

    rebakeActive
  };
});
