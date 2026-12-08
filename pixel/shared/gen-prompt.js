/**
 * What the picture page (web/js/generate.js) and other AIs (lib/mcp-make.mjs) send to an image model, and how its picture is cleaned up by default: one place for both.
 *   isCharacterKind(presets, kindId)
 *   formFor(presets, kind, over)           the settings of a kind of asset, with what was chosen instead → { w, h, view, outline, colors, pivot, bg }
 *   genPrompt(presets, kind, form, { subject, style })   the text for the model
 *   cleanupFor({ size, colors, pivot }, params)          the settings of the cleanup panel for such a picture
 */
import { DEFAULT_PIXELIZE } from "./pixelize.js";

/** kinds with directions / actions (or the built-in "character") are characters: they get animations */
export function isCharacterKind(presets, kindId) {
  const k = presets.kinds.find(x => x.id === kindId);
  return kindId === "character" || Boolean(k && (k.directions || k.actions));
}

export const formFor = (presets, k, over = {}) => ({
  w: over.w ?? k.size?.[0] ?? 32, h: over.h ?? k.size?.[1] ?? 32, view: over.view ?? k.view ?? "front", outline: over.outline ?? k.outline ?? true,
  colors: over.colors ?? k.colors ?? 16, pivot: over.pivot ?? k.pivot ?? "center", bg: over.bg ?? k.bg ?? "transparent"
});

export function genPrompt(presets, k, f, { subject = "", style = null } = {}) {
  const v = presets.views.find(x => x.id === f.view), b = presets.backgrounds.find(x => x.id === f.bg), prefix = style?.prefix?.trim();
  return (k.fill && presets.promptTemplateFill ? presets.promptTemplateFill : presets.promptTemplate)
    .replace(/\{style\}\s*/, () => (prefix ? prefix + (/[.。]$/.test(prefix) ? " " : ". ") : ""))
    .replace("{subject}", () => subject.trim() || "(describe the subject)")
    .replace("{kindHint}", () => k.hint || "")
    // (a character is going to be animated: every foot has to be a side view too, not only the face)
    .replace("{view}", () => (isCharacterKind(presets, k.id) && v?.promptCharacter) || v?.prompt || "")
    .replace("{w}", f.w).replace("{h}", f.h)
    .replace("{colors}", f.colors)
    .replace("{outline}", f.outline ? "1-pixel dark outline around the subject" : "No outline")
    .replace("{bg}", () => b?.prompt || "Transparent background.");
}

export const cleanupFor = (preset = {}, params = null) => ({
  ...DEFAULT_PIXELIZE, colors: preset.colors ?? 16, outline: "none", canvas: null, align: preset.pivot === "bottom" ? "bottom" : "center", paletteId: "auto", customPalette: "",
  fallbackWidth: preset.size?.[0] ? Math.max(preset.size[0], 16) * 2 : 64, ...(params || {})
});
