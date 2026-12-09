/**
 * PixelPipeline: dark or light, the same as in the pixel workbench. The two pages are on two ports, so neither sees the other's localStorage; cookies don't know ports:
 * pp_theme is what he chose last in either page, pp_pixel is where the pixel workbench is (both written by pixel/web/js/theme.js and here). Before the first picture: /pp-shared/first.js.
 */
import React from "react";
import { Keyboard, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import { openKeys } from "@ui/pp/files-windows";
import { say } from "@ui/pp/texts-files";

const cookie = (name: string) => { const m = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(document.cookie); return m ? decodeURIComponent(m[1]) : null; };
const keep = (theme: string) => { document.cookie = `pp_theme=${theme}; path=/; max-age=31536000; SameSite=Strict`; };
const theme = () => { const t = cookie("pp_theme"); return t === "light" || t === "dark" ? t : null; }, LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** where the pixel workbench is: what it said itself, what it said when it opened this page, otherwise its usual place */
export const pixelUrl = () => [cookie("pp_pixel"), new URLSearchParams(location.search).get("pp-px")].find(u => u && LOCAL.test(u)) || `${location.protocol}//${location.hostname}:4280`;

// (upstream keeps the theme in its settings on the server: what he chose last counts, wherever that was)
const b = getHostBridge(), fetchSettings = b.fetchSettings, update = useStudioStore.getState().updateStudioSettings;
b.fetchSettings = async () => { const s = await fetchSettings!(), t = theme(); if (!t) return s; return { ...s, theme: t }; };
useStudioStore.setState({ updateStudioSettings: async patch => { if (patch.theme) keep(patch.theme); await update(patch); } });
const look = () => { const t = theme(), s = useStudioStore.getState(); if (t && s.booted && s.studioSettings.theme !== t) void update({ theme: t }); };
window.addEventListener("focus", look);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") look(); });

/** at the bottom of the rail */
export const RailTools: React.FC = () => {
  useTranslation();
  const light = useStudioStore(s => s.studioSettings.theme === "light"), set = useStudioStore(s => s.updateStudioSettings);
  return (
    <>
      <button type="button" className="v2-rail-btn" data-act="theme" title={say(light ? "toDark" : "toLight")} onClick={() => set({ theme: light ? "dark" : "light" })}>{light ? <Moon size={17} /> : <Sun size={17} />}<span className="v2-rail-lbl">{say(light ? "dark" : "light")}</span></button>
      <button type="button" className="v2-rail-btn" data-act="keys" title={say("keysHint")} onClick={openKeys}><Keyboard size={17} /><span className="v2-rail-lbl">{say("keys")}</span></button>
    </>
  );
};
export const RailHome: React.FC = () => { useTranslation(); return <a className="v2-rail-btn ppf-home" data-act="to-pixel" href={pixelUrl()} target="pp-pixel" title={say("toPixelHint")}><img src="/pp-shared/icon-vfx.png" alt="" width={24} height={24} /><span className="v2-rail-lbl">{say("toPixelShort")}</span></a>; };
