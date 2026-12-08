/**
 * Pictures of a character by an image model: what is sent and what is made of the answer. For the character page (web/js/character.js) and for other AIs (lib/mcp-make.mjs).
 * settings: the page's (bg, note, keepPalette, matchHeight, mirror …); style: one of styles.json or null; height: of the character in real pixels
 *   withStyle(style, text)   bgPrompt(settings)
 *   directionPrompt(d, o)    one view;  directionsPrompt(list, o): all of them in one picture      o: { settings, prompts, style, height }
 *   solidRef(img, bg)        the reference picture on a solid background: for the edit endpoints a transparent area means "draw here", which makes the model keep the reference pose
 *   procOpts(settings, palette, refHeight)      how the answer is cut (character.js processStrip)
 *   mirrorSource(d, set, mirror)   which view d is the mirror image of, or null
 */
import * as C from "./character.js";

export const withStyle = (style, text) => (style?.prefix ? `${style.prefix.trim()} ${text}` : text);
export const bgPrompt = settings => C.BACKGROUNDS[settings.bg] || C.BACKGROUNDS.transparent;
export const directionPrompt = (d, { settings, prompts, style = null, height }) => withStyle(style, C.buildPrompt(prompts.direction, { view: `${C.DIRECTIONS[d].prompt}. ${C.NO_EXTRA_ITEMS}`, bg: bgPrompt(settings), note: settings.note, height }));
export const directionsPrompt = (list, { settings, prompts, style = null, height }) => withStyle(style, C.buildPrompt(prompts.directions, {
  count: list.length, list: list.map((d, i) => `${i + 1}) ${C.DIRECTIONS[d].prompt}`).join(", "), bg: bgPrompt(settings), note: [C.NO_EXTRA_ITEMS, settings.note].filter(Boolean).join(" "), height
}));
export function solidRef(img, bg) {
  const c = { magenta: [255, 0, 255], green: [0, 255, 0] }[bg] || [255, 255, 255], out = img.rgba.slice();
  for (let i = 0; i < out.length; i += 4) { const a = out[i + 3] / 255; for (let k = 0; k < 3; k++) out[i + k] = out[i + k] * a + c[k] * (1 - a); out[i + 3] = 255; }
  return { rgba: out, w: img.w, h: img.h };
}
export const procOpts = (settings, palette, refHeight) => ({ palette: settings.keepPalette ? palette : null, colors: settings.keepPalette ? 0 : 16, refHeight, matchHeight: settings.matchHeight !== false });
export const mirrorSource = (d, set, mirror) => (mirror && C.MIRROR_OF[d] && set.includes(C.MIRROR_OF[d]) ? C.MIRROR_OF[d] : null);
