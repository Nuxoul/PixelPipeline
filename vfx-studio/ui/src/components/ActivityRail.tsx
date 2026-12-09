import React from "react";
import { Box, Layers, Settings, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";

export const ActivityRail: React.FC = () => {
  const { t } = useTranslation();
  const activeSection = useStudioStore(s => s.activeSection);
  const setActiveSection = useStudioStore(s => s.setActiveSection);

  const items: Array<{ id: "workbench" | "gallery" | "settings"; label: string; icon: React.ReactNode }> = [
    { id: "workbench", label: t("nav.workbench"), icon: <Layers size={18} /> },
    { id: "gallery", label: t("nav.gallery"), icon: <Sparkles size={18} /> },
    { id: "settings", label: t("nav.settings"), icon: <Settings size={18} /> }
  ];

  return (
    <nav className="v2-rail" aria-label={t("nav.ariaMain")}>
      <div className="v2-rail-brand" title="Anormal VFX Studio">
        <span className="v2-brand-mark" style={{ width: 28, height: 28 }}>
          <Box size={15} strokeWidth={2.4} />
        </span>
      </div>

      <div className="v2-rail-top">
        {items.slice(0, 2).map(it => (
          <button
            key={it.id}
            type="button"
            className={`v2-rail-btn ${activeSection === it.id ? "active" : ""}`}
            onClick={() => setActiveSection(it.id)}
            title={it.label}
          >
            {it.icon}
            <span className="v2-rail-lbl">{it.id === "workbench" ? t("nav.workbench") : t("nav.galleryShort")}</span>
          </button>
        ))}
      </div>

      <div className="v2-rail-bottom">
        <button
          type="button"
          className={`v2-rail-btn ${activeSection === "settings" ? "active" : ""}`}
          onClick={() => setActiveSection("settings")}
          title={t("nav.settingsTitle")}
        >
          <Settings size={18} />
          <span className="v2-rail-lbl">{t("nav.settings")}</span>
        </button>
      </div>
    </nav>
  );
};
