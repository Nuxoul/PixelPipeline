/**
 * What the picture page (web/js/generate.js) and other AIs (lib/mcp-make.mjs) send to an image model, and how its picture is cleaned up by default: one place for both.
 *   isCharacterKind(presets, kindId)
 *   formFor(presets, kind, over)           the settings of a kind of asset, with what was chosen instead → { w, h, view, outline, colors, pivot, bg }
 *   genPrompt(presets, kind, form, { subject, style })   the text for the model
 *   drawsFigure(presets, kind)             a figure that stands on feet (also his own kinds, made from such a one)
 *   feetFor(presets, kind, view)           the last sentence of the prompt: which way the feet point ("" = nothing to say)
 *   cleanupFor({ size, colors, pivot }, params)          the settings of the cleanup panel for such a picture
 */
import { DEFAULT_PIXELIZE } from "./pixelize.js";
import { feetLine, FEET_IF, isTurned } from "./character.js";

/** kinds with directions / actions (or the built-in "character") are characters: they get animations */
export function isCharacterKind(presets, kindId) {
  const k = presets.kinds.find(x => x.id === kindId);
  return kindId === "character" || Boolean(k && (k.directions || k.actions));
}

const PART = /portrait|head-and-shoulders|close-up|bust\b|头像|立绘半身/i, FIGURE = /\b(character|hero|heroine|creature|monster|enemy|boss|warrior|npc|humanoid|unit)\b|人物|角色|英雄|怪|小兵|主角/i, THING = /\b(weapon|tool|item|icon|projectile|tile|background|tower|building|vehicle)\b|武器|道具|图标|地块|背景|建筑/i;
/** his own kinds (my_…) keep only the words of the kind they were made from, not that it has directions */
export const drawsFigure = (presets, k) => isCharacterKind(presets, k.id) || ((k.mine || /^my_/.test(k.id)) && !PART.test(`${k.hint} ${k.name}`) && FIGURE.test(`${k.hint} ${k.name}`) && !THING.test(k.hint || ""));
export function feetFor(presets, k, view) {
  if (k.fill || PART.test(`${k.hint} ${k.name}`)) return "";
  const figure = drawsFigure(presets, k), own = k.mine || /^my_/.test(k.id);
  if (view === "side") return figure ? feetLine("right") : own ? FEET_IF : "";
  return figure && ["three_quarter", "isometric"].includes(view) ? FEET_IF : "";
}
const SIDE_TURNED = "SIDE VIEW, facing RIGHT, the head and chest turned slightly toward the viewer as the style says, but the hips, knees and ALL feet point to the RIGHT edge of the picture. Every foot is drawn from the side with its toes (or claws) to the right, never turned toward the viewer. Standing still with the near and the far leg a little apart so that both can be seen, knees nearly straight, soles flat on the same ground line. Arms relaxed, not crossed in front of the body, both hands visible";

export const formFor = (presets, k, over = {}) => ({
  w: over.w ?? k.size?.[0] ?? 32, h: over.h ?? k.size?.[1] ?? 32, view: over.view ?? k.view ?? "front", outline: over.outline ?? k.outline ?? true,
  colors: over.colors ?? k.colors ?? 16, pivot: over.pivot ?? k.pivot ?? "center", bg: over.bg ?? k.bg ?? "transparent"
});

export function genPrompt(presets, k, f, { subject = "", style = null } = {}) {
  const v = presets.views.find(x => x.id === f.view), b = presets.backgrounds.find(x => x.id === f.bg), prefix = style?.prefix?.trim();
  const figure = drawsFigure(presets, k), turned = figure && f.view === "side" && isTurned(`${prefix || ""} ${subject}`), feet = feetFor(presets, k, f.view);
  const text = (k.fill && presets.promptTemplateFill ? presets.promptTemplateFill : presets.promptTemplate)
    .replace(/\{style\}\s*/, () => (prefix ? prefix + (/[.。]$/.test(prefix) ? " " : ". ") : ""))
    .replace("{subject}", () => subject.trim() || "(describe the subject)")
    .replace("{kindHint}", () => k.hint || "")
    // (a character is going to be animated: every foot has to be a side view too, not only the face)
    .replace("{view}", () => (turned ? SIDE_TURNED : (figure && v?.promptCharacter) || v?.prompt || ""))
    .replace("{w}", f.w).replace("{h}", f.h)
    .replace("{colors}", f.colors)
    .replace("{outline}", f.outline ? "1-pixel dark outline around the subject" : "No outline")
    .replace("{bg}", () => b?.prompt || "Transparent background.");
  // (last: whatever the style and his own words say about the angle)
  return feet ? `${text.trim()} ${feet}` : text;
}

export const cleanupFor = (preset = {}, params = null) => ({
  ...DEFAULT_PIXELIZE, colors: preset.colors ?? 16, outline: "none", canvas: null, align: preset.pivot === "bottom" ? "bottom" : "center", paletteId: "auto", customPalette: "",
  fallbackWidth: preset.size?.[0] ? Math.max(preset.size[0], 16) * 2 : 64, ...(params || {})
});
