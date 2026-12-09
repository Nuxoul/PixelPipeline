import React, { useEffect, useState } from "react";
import { Palette, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { generateMonotonicPalette } from "@sdk/assets/palettes/index.js";
import { savePalette } from "@ui/pp/files-acts"; // PixelPipeline
import { useStudioStore } from "@ui/store/studio-store";

const LEVEL_KEYS = ["l0", "l1", "l2", "l3", "l4", "l5", "l6"] as const;

export const PaletteEditorModal: React.FC = () => {
  const { t } = useTranslation();
  const levelLabels = LEVEL_KEYS.map(k => t(`palette.levels.${k}`));
  const open = useStudioStore(s => s.paletteModalOpen);
  const setOpen = useStudioStore(s => s.setPaletteModalOpen);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const customPalettes = useStudioStore(s => s.customPalettes);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  const showToast = useStudioStore(s => s.showToast);

  const [name, setName] = useState(() => t("palette.defaultNameCustom"));
  const [baseHex, setBaseHex] = useState("#4f8cff");
  const [colors, setColors] = useState<string[]>(() => generateMonotonicPalette("#4f8cff"));
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<any | null>(null); // PixelPipeline
  const [applies, setApplies] = useState(true); // (opened from the list: the selected node stays as it is)
  const close = () => {
    useStudioStore.setState({ ppPalette: undefined } as any);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    // PixelPipeline: one of his from the list is changed; otherwise as upstream, but the one of the selected node is changed too, not made once more
    const mine = (useStudioStore.getState() as any).ppPalette;
    setEditing(null);
    setApplies(mine === undefined);
    if (mine) {
      setEditing(mine);
      setName(mine.name);
      setColors([...mine.colors]);
      setBaseHex(mine.colors[4] || baseHex);
      return;
    }
    if (mine === null) {
      useStudioStore.setState({ ppPalette: undefined } as any);
      setName(t("palette.newName"));
      setColors(generateMonotonicPalette(baseHex));
      return;
    }
    const tab = tabs.find(t => t.path === activePath);
    const node = tab?.file.graph.nodes.find(n => n.id === selectedNodeIds[0]);
    if (node?.type === "palette") {
      const existing = customPalettes.find((p: any) => p.id === node.data?.assetId);
      if (existing) {
        setEditing(existing); // PixelPipeline
        setName(existing.name || t("palette.defaultName"));
        setColors([...existing.colors]);
        return;
      }
    }
    setName(t("palette.newName"));
    setColors(generateMonotonicPalette(baseHex));
  }, [open]);

  if (!open) return null;

  const regenerateFromBase = (hex: string) => {
    setBaseHex(hex);
    setColors(generateMonotonicPalette(hex));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanName = name.trim() || t("palette.defaultName");
      const id = editing?.id || `cpal_${Date.now().toString(36)}`; // PixelPipeline
      const newPal = {
        id,
        type: "palette",
        custom: true,
        name: cleanName,
        description: t("palette.customDescription"),
        colors: [...colors]
      };
      await savePalette(newPal); // PixelPipeline: into the list as it is on the disk now
      const tab = tabs.find(t => t.path === activePath);
      const selNode = tab?.file.graph.nodes.find(n => n.id === selectedNodeIds[0]);

      // Apply automatically to selected palette node if one is active
      if (selNode?.type === "palette" && !editing && applies) {
        mutateActiveFile(
          f => {
            const tgt = f.graph.nodes.find(x => x.id === selNode.id);
            if (tgt) tgt.data = { ...(tgt.data || {}), assetId: id };
          },
          { pushUndo: true, rebake: "full" }
        );
      }
      showToast(t("palette.toastSaved", { name: cleanName }));
      close();
    } catch (err: any) {
      console.error("[palette] save failed", err);
      showToast(t("palette.toastSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="v2-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && close()} onClick={e => e.target === e.currentTarget && e.detail === 0 && close()}>
      <div className="v2-modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
        <div className="v2-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Palette size={15} color="var(--accent-lime)" />
            <span style={{ fontWeight: 600 }}>{t("palette.title")}</span>
          </div>
          <button className="v2-icon-btn" aria-label={t("common.close")} onClick={close}>
            <X size={14} />
          </button>
        </div>

        <div className="v2-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="v2-field">
            <label>{t("palette.nameLabel")}</label>
            <input className="v2-input" value={name} onChange={e => setName(e.target.value)} />
          </div>

          <div className="v2-field">
            <label>{t("palette.baseLabel")}</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="color"
                value={baseHex}
                onChange={e => regenerateFromBase(e.target.value)}
                style={{ width: 42, height: 30, background: "transparent", border: "1px solid var(--border-subtle)", borderRadius: 6 }}
              />
              <input
                className="v2-input mono"
                value={baseHex}
                onChange={e => regenerateFromBase(e.target.value)}
                style={{ flex: 1 }}
              />
              <button className="v2-btn sm" onClick={() => regenerateFromBase(baseHex)}>
                {t("palette.recalc")}
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
            {colors.map((hex, i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <input
                  type="color"
                  value={hex}
                  onChange={e => {
                    const next = [...colors];
                    next[i] = e.target.value;
                    setColors(next);
                  }}
                  style={{ width: "100%", height: 34, border: "1px solid var(--border-subtle)", borderRadius: 4, background: "transparent", cursor: "pointer" }}
                />
                <span style={{ fontSize: 10, color: "var(--text-3)" }}>{levelLabels[i]}</span>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", height: 18, borderRadius: 4, overflow: "hidden", border: "1px solid var(--border-subtle)" }}>
            {colors.map((hex, i) => (
              <div key={i} style={{ flex: 1, background: hex }} title={`${levelLabels[i]} ${hex}`} />
            ))}
          </div>
        </div>

        <div className="v2-modal-foot">
          <button className="v2-btn" onClick={close}>{t("common.cancel")}</button>
          <button className="v2-btn lime" onClick={handleSave} disabled={saving}>
            {saving ? t("common.saving") : t("palette.saveApply")}
          </button>
        </div>
      </div>
    </div>
  );
};
