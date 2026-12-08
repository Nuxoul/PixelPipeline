/** A picture of an effect for the AI that writes it: every frame, numbered from 1, around a grey figure 54 pixels high that faces right. */
import { decodePng } from "../pixel/lib/png.mjs";
import { sheetOf } from "../pixel/lib/mcp-draw.mjs";

const W = 40, H = 58, CX = 18, BASE = 55, GREY = [128, 134, 148, 255], DARK = [92, 98, 112, 255];
/** head, body, arm forward, legs: enough to see how big the effect is and where */
function figure() {
  const px = new Uint8ClampedArray(W * H * 4), put = (x, y, c) => px.set(c, (y * W + x) * 4), box = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, c); };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x - 7.5) ** 2 + (y - 7.5) ** 2 < 60) put(CX - 7 + x, BASE - 53 + y, GREY);
  box(CX + 5, BASE - 47, CX + 6, BASE - 46, DARK); box(CX - 5, BASE - 38, CX + 5, BASE - 19, GREY); box(CX + 2, BASE - 34, CX + 13, BASE - 31, DARK); box(CX - 5, BASE - 18, CX - 2, BASE, GREY); box(CX + 2, BASE - 18, CX + 5, BASE, DARK); box(CX + 6, BASE - 1, CX + 7, BASE, DARK); box(CX - 1, BASE - 1, CX, BASE, GREY);
  return px;
}
/** where on the figure each kind of effect belongs, from its feet's middle */
const POINT = { ground: [0, 0], body: [0, -27], hand: [13, -32] };

/** clip: answer of /api/pp/mcp/try; anchor: the effect's → { png: base64, shown } */
export function effectSheet(clip, anchor) {
  const strips = Object.fromEntries(["front", "back"].map(k => [k, clip[k] ? decodePng(Buffer.from(clip[k].slice(clip[k].indexOf(",") + 1), "base64")) : null])), kind = anchor === "ground" ? "ground" : anchor === "caster" || anchor === "caster_to_target" ? "hand" : "body", [px, py] = POINT[kind], m = clip.marks[kind], path = clip.travel?.path || [];
  const at = i => [px - m.x + (path[i]?.[0] || 0), py - m.y + (path[i]?.[1] || 0)], box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  for (let i = 0; i < clip.count; i++) { const [x, y] = at(i); box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x + clip.w); box.y1 = Math.max(box.y1, y + clip.h); }
  const lay = k => (dst, w, h, o, i) => {
    const s = strips[k], [ox, oy] = at(i);
    if (s) for (let y = 0; y < clip.h; y++) for (let x = 0; x < clip.w; x++) { const p = (y * s.w + i * clip.w + x) * 4, X = o.cx + ox + x, Y = o.base + oy + y; if (s.rgba[p + 3] && X >= 0 && Y >= 0 && X < w && Y < h) dst.set(s.rgba.subarray(p, p + 4), (Y * w + X) * 4); }
  };
  const f = figure(), first = (clip.trimStart || 0) + 1, r = sheetOf({ frames: Array.from({ length: clip.count }, () => f), w: W, h: H, cx: CX, base: BASE, first, hits: clip.hitFrame >= 0 ? [clip.hitFrame + first] : [], effects: { box, back: lay("back"), front: lay("front") } });
  return { png: r.png.toString("base64"), shown: r.shown, hit: clip.hitFrame >= 0 ? clip.hitFrame + first : null };
}
