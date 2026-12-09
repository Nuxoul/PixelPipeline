import React, { useEffect, useMemo, useState } from "react";
import {
  Box,
  Brush,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Folder,
  FolderPlus,
  Layers,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  Zap
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import type { FsEntry } from "@host/bridge-types";

interface FileCtxMenu {
  x: number;
  y: number;
  target: FsEntry | null;
}

export const LeftResourceDock: React.FC = () => {
  const { t } = useTranslation();
  const parametricShapes = [
    { kind: "ribbon", assetId: null, name: t("dock.shapeRibbon"), desc: t("dock.shapeRibbonDesc") },
    { kind: "projectile", assetId: null, name: t("dock.shapeProjectile"), desc: t("dock.shapeProjectileDesc") },
    { kind: "beam", assetId: null, name: t("dock.shapeBeam"), desc: t("dock.shapeBeamDesc") },
    { kind: "emitter", assetId: null, name: t("dock.shapeEmitter"), desc: t("dock.shapeEmitterDesc") }
  ];
  const leftDockOpen = useStudioStore(s => s.leftDockOpen);
  const leftTab = useStudioStore(s => s.leftTab);
  const setLeftTab = useStudioStore(s => s.setLeftTab);
  const workspaceMode = useStudioStore(s => s.workspaceMode);
  const entries = useStudioStore(s => s.entries);
  const templates = useStudioStore(s => s.templates);
  const hiddenNodes = useStudioStore(s => s.hiddenNodes);
  const customShapes = useStudioStore(s => s.customShapes);
  const registry = useStudioStore(s => s.registry);
  const activePath = useStudioStore(s => s.activePath);

  const openFile = useStudioStore(s => s.openFile);
  const createNewEffect = useStudioStore(s => s.createNewEffect);
  const createFolder = useStudioStore(s => s.createFolder);
  const renameEntry = useStudioStore(s => s.renameEntry);
  const duplicateFile = useStudioStore(s => s.duplicateFile);
  const deleteEntry = useStudioStore(s => s.deleteEntry);
  const moveEntry = useStudioStore(s => s.moveEntry);
  const refreshTree = useStudioStore(s => s.refreshTree);

  const spawnNode = useStudioStore(s => s.spawnNode);
  const hideCatalogNode = useStudioStore(s => s.hideCatalogNode);
  const restoreCatalogNodes = useStudioStore(s => s.restoreCatalogNodes);
  const deleteGeneratedAsset = useStudioStore(s => s.deleteGeneratedAsset);
  const deleteCustomPalette = useStudioStore(s => s.deleteCustomPalette);
  const deleteCustomShape = useStudioStore(s => s.deleteCustomShape);
  const setSketchModalOpts = useStudioStore(s => s.setSketchModalOpts);
  const setPaletteModalOpen = useStudioStore(s => s.setPaletteModalOpen);
  const showToast = useStudioStore(s => s.showToast);

  const [fileFilter, setFileFilter] = useState("");
  const [nodeFilter, setNodeFilter] = useState("");
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set(["attack", "projectile", "status"]));
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    shapes: true,
    traits: true,
    elements: true,
    palettes: true,
    textures: false,
    mc3d: true
  });
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<FileCtxMenu | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close, true);
    };
  }, [ctxMenu]);

  const hiddenSet = useMemo(() => new Set(hiddenNodes || []), [hiddenNodes]);

  const toggleFolder = (p: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const toggleGroup = (key: string) => {
    setOpenGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const modeTemplates = useMemo(() => {
    return (templates || []).filter(tpl => {
      const pipe = tpl.pipeline || tpl.data?.pipeline || "pixel";
      return workspaceMode === "3d" ? pipe === "mc3d" : pipe !== "mc3d";
    });
  }, [templates, workspaceMode]);

  const qNode = nodeFilter.trim().toLowerCase();

  const matchesFilter = (text: string) => !qNode || text.toLowerCase().includes(qNode);

  const bodies = useMemo(
    () =>
      (registry?.list("body") || []).filter(
        (b: any) => !hiddenSet.has(`body:${b.id}`) && matchesFilter(`${b.name} ${b.id} ${b.description || ""}`)
      ),
    [registry, hiddenSet, qNode]
  );

  const traits = useMemo(
    () =>
      (registry?.list("trait") || []).filter(
        (t: any) => !hiddenSet.has(`trait:${t.id}`) && matchesFilter(`${t.name} ${t.id} ${t.description || ""}`)
      ),
    [registry, hiddenSet, qNode]
  );

  const elements = useMemo(
    () =>
      (registry?.list("element") || []).filter(
        (el: any) => !hiddenSet.has(`element:${el.id}`) && matchesFilter(`${el.name} ${el.id} ${el.description || ""}`)
      ),
    [registry, hiddenSet, qNode]
  );

  const palettes = useMemo(
    () =>
      (registry?.list("palette") || []).filter(
        (p: any) => !hiddenSet.has(`palette:${p.id}`) && matchesFilter(`${p.name} ${p.id} ${p.description || ""}`)
      ),
    [registry, hiddenSet, qNode]
  );

  const textures = useMemo(
    () =>
      (registry?.list("texture") || []).filter(
        (t: any) => !hiddenSet.has(`texture:${t.id}`) && matchesFilter(`${t.name} ${t.id} ${t.description || ""}`)
      ),
    [registry, hiddenSet, qNode]
  );

  const mcShaders = useMemo(
    () =>
      workspaceMode === "3d"
        ? (registry?.list("mc_shader") || []).filter(
            (s: any) => !hiddenSet.has(`mc_shader:${s.id}`) && matchesFilter(`${s.name} ${s.id}`)
          )
        : [],
    [registry, hiddenSet, qNode, workspaceMode]
  );

  const mcPostfx = useMemo(
    () =>
      workspaceMode === "3d"
        ? (registry?.list("mc_postfx") || []).filter(
            (s: any) => !hiddenSet.has(`mc_postfx:${s.id}`) && matchesFilter(`${s.name} ${s.id}`)
          )
        : [],
    [registry, hiddenSet, qNode, workspaceMode]
  );

  const filteredShapes = useMemo(
    () => (customShapes || []).filter((sh: any) => matchesFilter(`${sh.name} ${sh.id}`)),
    [customShapes, qNode]
  );

  const startAssetDrag = (e: React.DragEvent, kind: string, assetId: string | null) => {
    e.dataTransfer.setData("application/vfx-asset", JSON.stringify({ kind, assetId }));
    e.dataTransfer.effectAllowed = "copy";
  };

  const quickSpawn = (kind: string, assetId: string | null) => {
    const id = spawnNode(kind, assetId);
    if (id) showToast(t("dock.toastAddedToCanvas"));
  };

  const handleFileContextMenu = (e: React.MouseEvent, target: FsEntry | null) => {
    e.preventDefault();
    e.stopPropagation();
    const clampedX = Math.min(e.clientX, window.innerWidth - 210);
    const clampedY = Math.min(e.clientY, window.innerHeight - 250);
    setCtxMenu({ x: clampedX, y: clampedY, target });
  };

  const handleRenameEntry = async (entry: FsEntry) => {
    setCtxMenu(null);
    const next = window.prompt(t("dock.renamePrompt"), entry.name);
    if (!next?.trim() || next.trim() === entry.name) return;
    try {
      await renameEntry(entry.path, next.trim());
    } catch (err: any) {
      console.error("[dock] rename failed", err);
      showToast(t("dock.toastRenameFailed"));
    }
  };

  const handleDeleteEntry = async (entry: FsEntry) => {
    setCtxMenu(null);
    const ok = window.confirm(t("dock.confirmDeleteEntry", { name: entry.name }));
    if (!ok) return;
    try {
      await deleteEntry(entry.path);
    } catch (err: any) {
      console.error("[dock] delete failed", err);
      showToast(t("dock.toastDeleteFailed"));
    }
  };

  const renderTreeNodes = (items: FsEntry[], depth = 0) => {
    const q = fileFilter.trim().toLowerCase();
    return items.map(item => {
      if (item.type === "folder") {
        const isOpen = q ? true : expandedFolders.has(item.path);
        const isDropTarget = dragOverFolder === item.path;
        return (
          <React.Fragment key={item.path}>
            <div
              className={`v2-tree-row ${isDropTarget ? "drop-target" : ""}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              draggable
              onDragStart={e => {
                e.dataTransfer.setData("application/vfx-fs-path", item.path);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={e => {
                if (e.dataTransfer.types.includes("application/vfx-fs-path")) {
                  e.preventDefault();
                  setDragOverFolder(item.path);
                }
              }}
              onDragLeave={() => setDragOverFolder(cur => (cur === item.path ? null : cur))}
              onDrop={e => {
                e.preventDefault();
                setDragOverFolder(null);
                const from = e.dataTransfer.getData("application/vfx-fs-path");
                if (from) moveEntry(from, item.path);
              }}
              onClick={() => toggleFolder(item.path)}
              onContextMenu={e => handleFileContextMenu(e, item)}
              title={t("dock.folderHint", { path: item.path })}
            >
              {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Folder size={13} color="var(--text-3)" />
              <span className="v2-tree-label">{item.name}</span>
            </div>
            {isOpen && item.children && renderTreeNodes(item.children, depth + 1)}
          </React.Fragment>
        );
      }

      if (q && !`${item.name} ${item.path}`.toLowerCase().includes(q)) return null;
      const isActive = item.path === activePath;
      return (
        <div
          key={item.path}
          className={`v2-tree-row ${isActive ? "active" : ""}`}
          style={{ paddingLeft: 20 + depth * 14 }}
          draggable
          onDragStart={e => {
            e.dataTransfer.setData("application/vfx-fs-path", item.path);
            e.dataTransfer.effectAllowed = "move";
          }}
          onClick={() => openFile(item.path)}
          onContextMenu={e => handleFileContextMenu(e, item)}
          title={t("dock.fileHint", { path: item.path })}
        >
          <FileCode2 size={13} color={isActive ? "var(--accent-lime)" : "var(--text-3)"} />
          <span className="v2-tree-label">{item.name}</span>
        </div>
      );
    });
  };

  return (
    <aside className={`v2-left ${leftDockOpen ? "open" : "collapsed"}`} aria-hidden={!leftDockOpen}>
      {/* 2-Tab Workbench Sidebar: Project Files & V1 Orthogonal Node Library */}
      <div className="v2-dock-tabs two-col">
        <button
          className={`v2-dock-tab ${leftTab === "files" ? "active" : ""}`}
          onClick={() => setLeftTab("files")}
        >
          {t("dock.tabFiles")}
        </button>
        <button
          className={`v2-dock-tab ${leftTab === "nodes" ? "active" : ""}`}
          onClick={() => setLeftTab("nodes")}
        >
          {t("dock.tabNodes")}
        </button>
      </div>

      {/* ==================== TAB 1: Project Files ==================== */}
      {leftTab === "files" && (
        <>
          <div className="v2-dock-toolbar" style={{ position: "relative" }}>
            <input
              className="v2-input"
              placeholder={t("dock.searchProjects")}
              value={fileFilter}
              onChange={e => setFileFilter(e.target.value)}
            />
            <button
              className="v2-btn icon sm lime"
              title={t("dock.newEffectHint")}
              onClick={() => setNewMenuOpen(o => !o)}
            >
              <Plus size={13} />
            </button>
            <button className="v2-btn icon sm" title={t("dock.newFolderHint")} onClick={() => createFolder("")}>
              <FolderPlus size={13} />
            </button>
            <button className="v2-btn icon sm" title={t("dock.refreshHint")} onClick={() => refreshTree()}>
              <RefreshCw size={12} />
            </button>

            {newMenuOpen && (
              <div className="v2-pop-menu" style={{ right: 8, width: 210, maxHeight: 360, overflowY: "auto" }}>
                <div style={{ fontSize: 10.5, color: "var(--text-3)", padding: "4px 8px" }}>{t("dock.quickCreate")}</div>
                {(workspaceMode === "3d"
                  ? [
                      { preset: "mc3d_slash", label: t("dock.preset3dSlash") },
                      { preset: "mc3d_beam", label: t("dock.preset3dBeam") }
                    ]
                  : [
                      { preset: "curve", label: t("dock.presetCurve") },
                      { preset: "body", label: t("dock.presetBody") },
                      { preset: "projectile", label: t("dock.presetProjectile") },
                      { preset: "emitter", label: t("dock.presetEmitter") },
                      { preset: "blank", label: t("dock.presetBlank") }
                    ]
                ).map(opt => (
                  <button
                    key={opt.preset}
                    className="v2-pop-item"
                    onClick={() => {
                      setNewMenuOpen(false);
                      createNewEffect(opt.preset, "", opt.label);
                    }}
                  >
                    + {opt.label}
                  </button>
                ))}

                {modeTemplates.length > 0 && (
                  <>
                    <div className="v2-pop-sep" />
                    <div style={{ fontSize: 10.5, color: "var(--text-3)", padding: "4px 8px" }}>{t("dock.fromTemplates")}</div>
                    {modeTemplates.slice(0, 12).map(tpl => (
                      <button
                        key={tpl.id}
                        className="v2-pop-item"
                        onClick={async () => {
                          setNewMenuOpen(false);
                          const copy = structuredClone(tpl.data);
                          copy.id = `tpl_${Date.now().toString(36)}`;
                          const rel = `${(copy.name || tpl.id).replace(/[\\/:*?"<>|]/g, "_")}.vfx.json`;
                          await getHostBridge().writeFile(rel, copy);
                          await refreshTree();
                          await openFile(rel);
                        }}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{tpl.name}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          <div
            className={`v2-scroll ${dragOverFolder === "__root__" ? "drop-root-active" : ""}`}
            style={{ padding: "4px 0" }}
            onContextMenu={e => handleFileContextMenu(e, null)}
            onDragOver={e => {
              if (e.dataTransfer.types.includes("application/vfx-fs-path")) {
                e.preventDefault();
                setDragOverFolder("__root__");
              }
            }}
            onDragLeave={() => setDragOverFolder(cur => (cur === "__root__" ? null : cur))}
            onDrop={e => {
              e.preventDefault();
              setDragOverFolder(null);
              const from = e.dataTransfer.getData("application/vfx-fs-path");
              if (from) moveEntry(from, "");
            }}
          >
            {renderTreeNodes(entries)}
            {entries.length === 0 && (
              <div style={{ padding: 14, color: "var(--text-3)", fontSize: 11.5 }}>
                {t("dock.emptyProjects")}
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== TAB 2: V1 Orthogonal Node Library ==================== */}
      {leftTab === "nodes" && (
        <>
          <div className="v2-dock-toolbar">
            <input
              className="v2-input"
              placeholder={t("dock.searchNodes")}
              value={nodeFilter}
              onChange={e => setNodeFilter(e.target.value)}
            />
          </div>

          <div className="v2-scroll">
            {/* Group 1: Shapes & Bodies */}
            <div className="v2-cat-group">
              <button type="button" className="v2-cat-head" onClick={() => toggleGroup("shapes")}>
                <span className="v2-badge-box">
                  <Layers size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupShapes")}</div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>
                    {t("dock.groupShapesCount", { count: parametricShapes.length + bodies.length + filteredShapes.length })}
                  </div>
                </div>
                {openGroups.shapes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>

              {openGroups.shapes && (
                <div className="v2-cat-items">
                  <button
                    className="v2-btn sm lime"
                    style={{ width: "100%" }}
                    onClick={() => setSketchModalOpts({ mode: "create" })}
                  >
                    <Brush size={12} />
                    <span>{t("dock.customShapeBtn")}</span>
                  </button>

                  {parametricShapes.filter(p => matchesFilter(`${p.name} ${p.desc}`)).map(item => (
                    <div
                      key={item.kind}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, item.kind, item.assetId)}
                      onDoubleClick={() => quickSpawn(item.kind, item.assetId)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5 }}>{item.name}</span>
                        <button
                          className="v2-btn icon sm"
                          style={{ width: 20, height: 20 }}
                          title={t("dock.addToCanvas")}
                          onClick={() => quickSpawn(item.kind, item.assetId)}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                      <span style={{ fontSize: 10.5, color: "var(--text-3)" }}>{item.desc}</span>
                    </div>
                  ))}

                  {filteredShapes.map((sh: any) => (
                    <div
                      key={sh.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "custom_shape", sh.id)}
                      onDoubleClick={() => quickSpawn("custom_shape", sh.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {sh.name}
                        </span>
                        <div style={{ display: "flex", gap: 3 }}>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.addToCanvas")}
                            onClick={() => quickSpawn("custom_shape", sh.id)}
                          >
                            <Plus size={11} />
                          </button>
                          <button
                            className="v2-btn icon sm danger"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.deleteCustomShape")}
                            onClick={() => {
                              if (window.confirm(t("dock.confirmDeleteShape", { name: sh.name }))) deleteCustomShape(sh.id);
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      <span style={{ fontSize: 10, color: "var(--accent-lime)" }}>
                        {t("dock.customCurvesInfo", { count: (sh.curves || []).length })}
                      </span>
                    </div>
                  ))}

                  {bodies.map((b: any) => (
                    <div
                      key={b.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "body", b.id)}
                      onDoubleClick={() => quickSpawn("body", b.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {b.name}
                        </span>
                        <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                          {b.aiGenerated && (
                            <button
                              className="v2-btn icon sm"
                              style={{ width: 20, height: 20 }}
                              title={t("canvas.saveAsCard")}
                              onClick={async e => {
                                e.stopPropagation();
                                const code = await getHostBridge().fetchGeneratedSource?.("body", b.id).catch(() => "");
                                window.dispatchEvent(
                                  new CustomEvent("vfx-open-card-modal", {
                                    detail: { mode: "save", presetName: b.name, sourceCode: code }
                                  })
                                );
                              }}
                            >
                              <Sparkles size={10} color="var(--accent-lime)" />
                            </button>
                          )}
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.addToCanvas")}
                            onClick={() => quickSpawn("body", b.id)}
                          >
                            <Plus size={11} />
                          </button>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={b.aiGenerated ? t("dock.deleteAiAsset") : t("dock.hideFromLibrary")}
                            onClick={() => {
                              if (b.aiGenerated) {
                                if (window.confirm(t("dock.confirmDeleteBody", { name: b.name }))) deleteGeneratedAsset("body", b.id);
                              } else {
                                hideCatalogNode(`body:${b.id}`);
                              }
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      <span style={{ fontSize: 10.5, color: b.aiGenerated ? "var(--accent-lime)" : "var(--text-3)" }}>
                        {b.aiGenerated ? t("dock.aiBodyBadge") : b.description || b.id}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group 2: Dynamic Traits */}
            <div className="v2-cat-group">
              <button type="button" className="v2-cat-head" onClick={() => toggleGroup("traits")}>
                <span className="v2-badge-box" style={{ color: "var(--port-trait)" }}>
                  <Sparkles size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupTraits")}</div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>{t("dock.groupTraitsCount", { count: traits.length })}</div>
                </div>
                {openGroups.traits ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>

              {openGroups.traits && (
                <div className="v2-cat-items">
                  <button
                    className="v2-btn sm"
                    style={{ width: "100%" }}
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent("vfx-open-composer", { detail: { createMode: "trait" } }))
                    }
                  >
                    <Sparkles size={11} color="var(--port-trait)" />
                    <span>{t("dock.newTraitBtn")}</span>
                  </button>
                  {traits.map((tr: any) => (
                    <div
                      key={tr.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "trait", tr.id)}
                      onDoubleClick={() => quickSpawn("trait", tr.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {tr.name}
                        </span>
                        <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                          {tr.aiGenerated && (
                            <button
                              className="v2-btn icon sm"
                              style={{ width: 20, height: 20 }}
                              title={t("dock.aiEditTraitTitle")}
                              onClick={() =>
                                window.dispatchEvent(
                                  new CustomEvent("vfx-open-composer", {
                                    detail: { createMode: "trait", editAsset: { kind: "trait", id: tr.id }, label: tr.name }
                                  })
                                )
                              }
                            >
                              <Pencil size={10} />
                            </button>
                          )}
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.addToCanvas")}
                            onClick={() => quickSpawn("trait", tr.id)}
                          >
                            <Plus size={11} />
                          </button>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={tr.aiGenerated ? t("dock.deleteAiTrait") : t("dock.hideGeneric")}
                            onClick={() => {
                              if (tr.aiGenerated) {
                                if (window.confirm(t("dock.confirmDeleteTrait", { name: tr.name }))) deleteGeneratedAsset("trait", tr.id);
                              } else {
                                hideCatalogNode(`trait:${tr.id}`);
                              }
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      <span style={{ fontSize: 10.5, color: tr.aiGenerated ? "var(--port-trait)" : "var(--text-3)" }}>
                        {tr.aiGenerated ? t("dock.aiTraitBadge") : tr.description || t("thumb.stage", { stage: tr.stage || "post" })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group 3: Elements */}
            <div className="v2-cat-group">
              <button type="button" className="v2-cat-head" onClick={() => toggleGroup("elements")}>
                <span className="v2-badge-box" style={{ color: "var(--port-element)" }}>
                  <Zap size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupElements")}</div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>{t("dock.groupElementsCount", { count: elements.length })}</div>
                </div>
                {openGroups.elements ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>

              {openGroups.elements && (
                <div className="v2-cat-items">
                  <button
                    className="v2-btn sm"
                    style={{ width: "100%" }}
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent("vfx-open-composer", { detail: { createMode: "element" } }))
                    }
                  >
                    <Zap size={11} color="var(--port-element)" />
                    <span>{t("dock.newElementBtn")}</span>
                  </button>
                  {elements.map((el: any) => (
                    <div
                      key={el.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "element", el.id)}
                      onDoubleClick={() => quickSpawn("element", el.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5 }}>{el.name}</span>
                        <div style={{ display: "flex", gap: 3 }}>
                          {el.aiGenerated && (
                            <button
                              className="v2-btn icon sm"
                              style={{ width: 20, height: 20 }}
                              title={t("dock.aiEditElementTitle")}
                              onClick={() =>
                                window.dispatchEvent(
                                  new CustomEvent("vfx-open-composer", {
                                    detail: { createMode: "element", editAsset: { kind: "element", id: el.id }, label: el.name }
                                  })
                                )
                              }
                            >
                              <Pencil size={10} />
                            </button>
                          )}
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.addToCanvas")}
                            onClick={() => quickSpawn("element", el.id)}
                          >
                            <Plus size={11} />
                          </button>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={el.aiGenerated ? t("dock.deleteAiElement") : t("dock.hideGeneric")}
                            onClick={() => {
                              if (el.aiGenerated) {
                                if (window.confirm(t("dock.confirmDeleteElement", { name: el.name }))) deleteGeneratedAsset("element", el.id);
                              } else {
                                hideCatalogNode(`element:${el.id}`);
                              }
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      <div style={{ fontSize: 10, color: "var(--text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {el.description || t("dock.elementFallback", { kit: el.audioKit || el.id })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Group 4: 7-Step Palettes */}
            <div className="v2-cat-group">
              <button type="button" className="v2-cat-head" onClick={() => toggleGroup("palettes")}>
                <span className="v2-badge-box" style={{ color: "var(--port-palette)" }}>
                  <Palette size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupPalettes")}</div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>{t("dock.groupPalettesCount", { count: palettes.length })}</div>
                </div>
                {openGroups.palettes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>

              {openGroups.palettes && (
                <div className="v2-cat-items">
                  <button
                    className="v2-btn sm"
                    style={{ width: "100%" }}
                    onClick={() => setPaletteModalOpen(true)}
                  >
                    <Palette size={11} color="var(--port-palette)" />
                    <span>{t("dock.newPaletteBtn")}</span>
                  </button>
                  {palettes.map((p: any) => (
                    <div
                      key={p.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "palette", p.id)}
                      onDoubleClick={() => quickSpawn("palette", p.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5 }}>{p.name}</span>
                        <div style={{ display: "flex", gap: 3 }}>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={t("dock.addToCanvas")}
                            onClick={() => quickSpawn("palette", p.id)}
                          >
                            <Plus size={11} />
                          </button>
                          <button
                            className="v2-btn icon sm"
                            style={{ width: 20, height: 20 }}
                            title={p.custom ? t("dock.deleteCustomPalette") : t("dock.hideGeneric")}
                            onClick={() => {
                              if (p.custom) {
                                if (window.confirm(t("dock.confirmDeletePalette", { name: p.name }))) deleteCustomPalette(p.id);
                              } else {
                                hideCatalogNode(`palette:${p.id}`);
                              }
                            }}
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      {Array.isArray(p.colors) && (
                        <div style={{ display: "flex", height: 10, borderRadius: 3, overflow: "hidden", border: "1px solid var(--border-subtle)" }}>
                          {p.colors.map((hex: string, idx: number) => (
                            <span key={idx} style={{ flex: 1, background: hex }} />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Optional Group: Brush Textures */}
            <div className="v2-cat-group">
              <button type="button" className="v2-cat-head" onClick={() => toggleGroup("textures")}>
                <span className="v2-badge-box" style={{ color: "var(--port-texture)" }}>
                  <Wand2 size={14} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupTextures")}</div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>{t("dock.countItems", { count: textures.length })}</div>
                </div>
                {openGroups.textures ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
              {openGroups.textures && (
                <div className="v2-cat-items">
                  {textures.map((tx: any) => (
                    <div
                      key={tx.id}
                      className="v2-lib-card"
                      draggable
                      onDragStart={e => startAssetDrag(e, "texture", tx.id)}
                      onDoubleClick={() => quickSpawn("texture", tx.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 11.5 }}>{tx.name}</span>
                        <button
                          className="v2-btn icon sm"
                          style={{ width: 20, height: 20 }}
                          onClick={() => quickSpawn("texture", tx.id)}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3D Only Group */}
            {workspaceMode === "3d" && (
              <div className="v2-cat-group">
                <button type="button" className="v2-cat-head" onClick={() => toggleGroup("mc3d")}>
                  <span className="v2-badge-box" style={{ color: "var(--port-shader)" }}>
                    <Box size={14} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>{t("dock.groupMc3d")}</div>
                    <div style={{ fontSize: 10, color: "var(--text-3)" }}>{t("dock.countItems", { count: mcShaders.length + mcPostfx.length })}</div>
                  </div>
                  {openGroups.mc3d ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {openGroups.mc3d && (
                  <div className="v2-cat-items">
                    {[...mcShaders.map((s: any) => ({ ...s, kind: "mc_shader" })), ...mcPostfx.map((s: any) => ({ ...s, kind: "mc_postfx" }))].map(
                      (item: any) => (
                        <div
                          key={`${item.kind}:${item.id}`}
                          className="v2-lib-card"
                          draggable
                          onDragStart={e => startAssetDrag(e, item.kind, item.id)}
                          onDoubleClick={() => quickSpawn(item.kind, item.id)}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                            <span style={{ fontWeight: 600, fontSize: 11.5 }}>{item.name}</span>
                            <button
                              className="v2-btn icon sm"
                              style={{ width: 20, height: 20 }}
                              onClick={() => quickSpawn(item.kind, item.id)}
                            >
                              <Plus size={11} />
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            )}

            {hiddenNodes.length > 0 && (
              <div style={{ padding: 10 }}>
                <button className="v2-btn sm" style={{ width: "100%" }} onClick={() => restoreCatalogNodes()}>
                  <RotateCcw size={11} />
                  <span>{t("dock.restoreHidden", { count: hiddenNodes.length })}</span>
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== File Tree Right-Click Context Menu ==================== */}
      {ctxMenu && (
        <div
          className="v2-ctx-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
        >
          {ctxMenu.target === null && (
            <>
              <button
                className="v2-pop-item"
                onClick={() => {
                  setCtxMenu(null);
                  createNewEffect("blank", "", t("store.blankEffect"));
                }}
              >
                <Plus size={12} />
                <span>{t("dock.ctxNewBlank")}</span>
              </button>
              <button
                className="v2-pop-item"
                onClick={() => {
                  setCtxMenu(null);
                  createFolder("");
                }}
              >
                <FolderPlus size={12} />
                <span>{t("dock.ctxNewFolder")}</span>
              </button>
              <div className="v2-pop-sep" />
              <button
                className="v2-pop-item"
                onClick={() => {
                  setCtxMenu(null);
                  refreshTree();
                }}
              >
                <RefreshCw size={12} />
                <span>{t("dock.ctxRefresh")}</span>
              </button>
            </>
          )}

          {ctxMenu.target?.type === "folder" && (
            <>
              <button
                className="v2-pop-item"
                onClick={() => {
                  const p = ctxMenu.target!.path;
                  setCtxMenu(null);
                  createNewEffect("blank", p, t("store.newEffect"));
                }}
              >
                <Plus size={12} />
                <span>{t("dock.ctxNewEffectHere")}</span>
              </button>
              <button
                className="v2-pop-item"
                onClick={() => {
                  const p = ctxMenu.target!.path;
                  setCtxMenu(null);
                  createFolder(p);
                }}
              >
                <FolderPlus size={12} />
                <span>{t("dock.ctxNewSubfolder")}</span>
              </button>
              <div className="v2-pop-sep" />
              <button className="v2-pop-item" onClick={() => handleRenameEntry(ctxMenu.target!)}>
                <Pencil size={12} />
                <span>{t("dock.ctxRenameFolder")}</span>
              </button>
              <button className="v2-pop-item danger" onClick={() => handleDeleteEntry(ctxMenu.target!)}>
                <Trash2 size={12} />
                <span>{t("dock.ctxDeleteFolder")}</span>
              </button>
            </>
          )}

          {ctxMenu.target?.type === "file" && (
            <>
              <button
                className="v2-pop-item"
                onClick={() => {
                  const p = ctxMenu.target!.path;
                  setCtxMenu(null);
                  openFile(p);
                }}
              >
                <FileCode2 size={12} />
                <span>{t("dock.ctxOpenProject")}</span>
              </button>
              <button className="v2-pop-item" onClick={() => handleRenameEntry(ctxMenu.target!)}>
                <Pencil size={12} />
                <span>{t("common.rename")}</span>
              </button>
              <button
                className="v2-pop-item"
                onClick={() => {
                  const p = ctxMenu.target!.path;
                  setCtxMenu(null);
                  duplicateFile(p);
                }}
              >
                <Copy size={12} />
                <span>{t("dock.ctxDuplicate")}</span>
              </button>
              <button
                className="v2-pop-item"
                onClick={() => {
                  const p = ctxMenu.target!.path;
                  setCtxMenu(null);
                  navigator.clipboard?.writeText(p).catch(() => {});
                  showToast(t("dock.toastCopiedPath", { path: p }));
                }}
              >
                <Copy size={12} />
                <span>{t("dock.ctxCopyPath")}</span>
              </button>
              <div className="v2-pop-sep" />
              <button className="v2-pop-item danger" onClick={() => handleDeleteEntry(ctxMenu.target!)}>
                <Trash2 size={12} />
                <span>{t("common.delete")}</span>
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
