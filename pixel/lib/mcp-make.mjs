/**
 * New characters (and other pictures) by another AI, from nothing to a skeleton (mcp-routes.mjs looks here, addresses /api/mcp/<name>; the tools: mcp/tools-character.mjs).
 * The same prompts, the same cleaning and the same cutting as on the pages: shared/gen-prompt.js, pixelize.js, the kinds of body.
 *   GET  making                     what can be chosen: kinds, views, styles, palettes, services (names only, never a key), the last pictures
 *   POST generate  { subject, kind?, style?, view?, width?, height?, colors?, outline?, background?, image_size?, references?: [picture | asset | data URL], count?, service?, model?, prompt?, dry? }
 *                  → { images, … }, or { job, running } after 45 s: the service goes on, nothing is lost.  POST generated { job } waits on
 *   POST import    { png: data URL | pixels: { rows, colors }, subject?, kind?, style? } → a picture, cleaned when it is real pixels already
 *   POST cleanup   { picture, … }   → { picture: c…, png }; on a cleaned one: paint, mirror. Where a picture is asked for, the name of an asset will do, too
 *   POST save      { picture, name, kind?, tags?, faces? }   → an asset; a character also gets its standing picture: ready for the skeleton
 *                  { picture, replace: asset }   a new version of something that is there; a character keeps its motions, its parts are cut from the new picture
 *   POST parts     { who, picture? | draw: true, service?, model?, replace_edited?, base? } → parts from a parts sheet instead of the standing picture
 *   POST frames    { who, action, changes?: [{ do, frame, … }], fps?, loop?, replace_edited?, base? } → the frames of an action, posed one by one; without changes: how they are
 *   POST directions { who, views: 4 | 8, pictures?: { down: picture }, draw?: [directions], replace_drawn?, note?, style?, service?, model?, dry? } → front, back … of a character
 *   GET  cut?who=  POST cut { who, body?, paint?: [{ part, box | pixels }], joints?: { id: [x, y] | null }, restart?, replace_edited?, base? } → the skeleton, with a picture
 */
import { estimatePitchByRuns } from "../shared/pixelize.js";
import fs from "node:fs";
import path from "node:path";
import { fail, one, find, actionOf, readJson, undoable, picture as motionPicture, listed } from "./mcp-routes.mjs";
import { readPicture, readable, readableRaw, drawImages, keepPicture, keepClean, picture, pickService, dataUrl, shrink, enlarge, start, waitFor, directionsOf } from "./pictures.mjs";
import { dataUrlToBuffer, encodePng, decodePng, sniffImage } from "./png.mjs";
import { cutState, cutStand, cutAhead, orderParts, partsOrder, cutParts, partsAhead, figureOf, posesFor, posesAhead, editedByHand, changeAction, cleanPose, revOf, setSides } from "./rig-routes.mjs";
import { now as worked, calmly, ask } from "./heavy.mjs";
import { isMotionKey, readMotion } from "./motion-routes.mjs";
import * as F from "../shared/feet.js";
import { autoLook } from "../shared/rig.js";
import { noteChange } from "./changes.mjs";
import { isCharacterKind, formFor, genPrompt, cleanupFor, drawsFigure, feetFor } from "../shared/gen-prompt.js";
import { FEET_IF } from "../shared/character.js";
import { BUILTIN_PALETTES, parseHexList, hexToRgb } from "../shared/palettes.js";
import { KINDS, isKind } from "../shared/bodies.js";
import * as C from "../shared/character.js";
import * as D from "../shared/char-draw.js";

const b64 = buf => Buffer.from(buf).toString("base64"), int = (v, lo, hi) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.max(lo, Math.min(hi, Math.round(+v))) : undefined), low = s => String(s ?? "").trim().toLowerCase();
/** by id or name; nothing said = the first one that fits */
function choose(list, v, what, or = null) { if (v === undefined || v === null || v === "") return or; const k = list.find(x => x.id === v) || list.find(x => low(x.name) === low(v)) || list.find(x => low(x.name).includes(low(v))); if (!k) throw fail(404, `没有${what}「${String(v).slice(0, 40)}」。有：${list.slice(0, 40).map(x => `${x.id}（${one(x.name)}）`).join("、") || "一个都没有"}`); return k; }
const kindsOf = p => [...p.kinds.filter(k => k.mine), ...p.kinds.filter(k => !k.mine)];

// ─── a new picture ─────────────────────────────────────────────────────────────

/** a whole prompt of the AI's own: it may be any view, so the sentence about the feet says "if" */
const withFeet = (p, kind, text) => (drawsFigure(p, kind) && feetFor(p, kind, "side") ? `${text} ${FEET_IF}` : text);
/** what is asked for → { kind, form, style, prompt, size } */
function order(ctx, b) {
  const p = ctx.loadPresets(), kind = choose(kindsOf(p), b.kind, "素材类型", p.kinds.find(k => k.id === "character")), style = choose(ctx.loadStyles(), b.style, "风格"), person = isCharacterKind(p, kind.id);
  const view = choose(p.views, b.view, "视角")?.id, bg = choose(p.backgrounds, b.background, "背景")?.id;
  // (a skeleton needs a side view: for a character that is the rule here, whatever its kind says)
  const form = formFor(p, kind, { w: int(b.width, 4, 512), h: int(b.height, 4, 512), view: view ?? (person ? "side" : undefined), outline: typeof b.outline === "boolean" ? b.outline : style ? style.outline !== false : undefined, colors: int(b.colors, 2, 64) ?? (style?.colors || undefined), bg });
  const size = b.image_size === undefined ? "1024x1024" : p.imageSizes.includes(b.image_size) ? b.image_size : (() => { throw fail(400, `image_size 要是 ${p.imageSizes.map(s => s || '""').join("、")} 里的一个`); })();
  const prompt = typeof b.prompt === "string" && b.prompt.trim() ? withFeet(p, kind, b.prompt.trim().slice(0, 12000)) : genPrompt(p, kind, form, { subject: String(b.subject || "").slice(0, 4000), style });
  return { presets: p, kind, form, style, person, size, prompt };
}
const metaOf = (o, b) => ({ kind: o.kind.id, subject: String(b.subject || "").slice(0, 2000), ...o.form, fill: Boolean(o.kind.fill || o.kind.id === "tile"), style: o.style ? { name: o.style.name, palette: o.style.palette } : null });

const assetOf = (ctx, s) => { const all = ctx.store.listAssets(""), v = String(s ?? ""), same = all.filter(x => low(one(x.name)) === low(v)); if (same.length > 1 && !all.some(x => x.id === v)) throw fail(409, `有 ${same.length} 个素材叫「${one(v)}」，用 id 说清楚：${same.slice(0, 10).map(x => x.id).join("、")}`); return all.find(x => x.id === v) || same[0] || null; };
/** a picture by its name, or the one an asset has now (real pixels) */
function pic(ctx, v) {
  const s = String(v ?? "").trim(), a = /^[rc]\d{8}_/.test(s) ? null : assetOf(ctx, s);
  if (!a) return picture(ctx, s);
  const ver = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
  return { id: a.id, ...decodePng(fs.readFileSync(path.join(ctx.store.assetDir(a.id), ver.file))), clean: true, meta: { kind: a.kind, subject: a.prompt || "", pivot: a.pivot, params: ver.params || null, source: a.source || null, finalPrompt: a.finalPrompt || "" } };
}

function reference(ctx, v) {
  const s = String(v || "");
  if (s.startsWith("data:")) { const im = readPicture(dataUrlToBuffer(s) || Buffer.alloc(0)); return dataUrl(Math.max(im.w, im.h) <= 256 ? enlarge(im, 768) : shrink(im, 1024)); }
  if (!/^[rc]\d{8}_/.test(s) && !assetOf(ctx, s)) throw fail(404, `没有参考图「${one(s).slice(0, 40)}」：要一张图的名字（r… 或 c…），或者素材库里一个素材的名字`);
  const p = pic(ctx, s);
  return dataUrl(p.clean ? enlarge(p, 768) : shrink(p, 1024));
}
const styleRefs = (ctx, st) => (st?.refs || []).flatMap(f => { try { return [dataUrl(shrink(readPicture(fs.readFileSync(path.join(ctx.styleRefDir(st.scope), f))), 1024))]; } catch { return []; } });

// ─── cleaning ──────────────────────────────────────────────────────────────────

const REAL = 160;   // a picture up to this size is real pixels already

/** how a picture is cleaned when nobody says anything: like the panel opens on the page. Real pixels stay exactly as they are */
function defaults(im) {
  const m = im.meta || {}, real = im.clean || Math.max(im.w, im.h) <= REAL, pal = m.style?.palette;
  const p = cleanupFor({ size: m.w ? [m.w, m.h] : undefined, colors: m.colors, pivot: m.pivot }, { canvas: m.fill && m.w ? [m.w, m.h] : null, ...(pal?.length ? { paletteId: "custom", customPalette: pal.map(c => `#${c}`).join(" "), palette: pal } : {}) });
  let holes = false;
  for (let i = 3; i < im.rgba.length && !holes; i += 4) holes = im.rgba[i] < 128;
  return real ? { ...p, pixelSize: 1, snap: false, colors: 0, merge: 0, orphans: false, palette: null, paletteId: "auto", customPalette: "", canvas: null, bg: holes ? "none" : "auto" } : p;
}

const COLOR = /^#?[0-9a-f]{6}$/i;
/** paint: [{ color: "#rrggbb" | "" (nothing), box: [x0, y0, x1, y1] | pixels: [[x, y], …] }] → how many pixels */
function painted(list, w, h, set) {
  let n = 0;
  for (const p of Array.isArray(list) ? list.slice(0, 2000) : []) {
    const at = Array.isArray(p?.box) && p.box.length === 4 && p.box.every(Number.isFinite) ? (([x0, y0, x1, y1]) => { const out = []; for (let y = Math.max(0, Math.min(y0, y1)); y <= Math.min(h - 1, Math.max(y0, y1)); y++) for (let x = Math.max(0, Math.min(x0, x1)); x <= Math.min(w - 1, Math.max(x0, x1)); x++) out.push([x, y]); return out; })(p.box.map(Math.round)) : Array.isArray(p?.pixels) ? p.pixels.slice(0, 100000) : null;
    if (!at) throw fail(400, "paint 里每一项都要有 box: [x0, y0, x1, y1] 或者 pixels: [[x, y], …]");
    for (const q of at) { const [x, y] = Array.isArray(q) ? q.map(v => Math.round(+v)) : []; if (x >= 0 && y >= 0 && x < w && y < h) { set(p, y * w + x); n++; } }
  }
  return n;
}

function clean(ctx, b) {
  const src = pic(ctx, b.picture), known = ["picture", "pixel_size", "height", "colors", "merge", "palette", "background", "background_tolerance", "remove_single_pixels", "outline", "trim", "canvas", "align", "mirror", "paint"], odd = Object.keys(b).find(k => !known.includes(k));
  if (odd) throw fail(400, `没有「${odd.slice(0, 30)}」这个参数。有：${known.join("、")}`);
  const changed = known.slice(1, 13).some(k => b[k] !== undefined), notes = [];
  let im, params, grid = null, info = null, from = src;
  if (src.clean && !changed) { im = { rgba: Uint8ClampedArray.from(src.rgba), w: src.w, h: src.h }; params = src.meta.params || null; } else {
    // (other settings for a cleaned picture: from its original again, unless it never had one)
    if (src.clean && src.meta.from) { from = picture(ctx, src.meta.from); if (src.meta.edited) notes.push("上次画上去的像素没有了：是从原图重新整理的"); }
    const p = { ...defaults(from), ...(src.clean && src.meta.params && src.meta.from ? src.meta.params : {}) };
    if (b.height !== undefined) { const H = int(b.height, 4, 512), tall = C.rawContentHeight(from.rgba, from.w, from.h); if (!H || !tall) throw fail(400, "height 不对，或者图是空的"); p.pixelSize = Math.max(1, tall / H); }
    if (b.pixel_size !== undefined) { if (b.pixel_size === "auto") p.pixelSize = "auto"; else { if (!(+b.pixel_size >= 1 && +b.pixel_size <= 256)) throw fail(400, "pixel_size 要是 \"auto\" 或 1 到 256：原图里一个像素格有多宽"); p.pixelSize = +b.pixel_size; } p.snap = p.pixelSize !== 1; }
    if (p.pixelSize !== "auto" && from.w / p.pixelSize * from.h / p.pixelSize > 1.2e6) throw fail(400, `这样会有 ${Math.round(from.w / p.pixelSize)}×${Math.round(from.h / p.pixelSize)} 个像素，pixel_size 要大一点`);
    if (b.colors !== undefined) p.colors = int(b.colors, 0, 256) ?? 16;
    if (b.merge !== undefined) p.merge = int(b.merge, 0, 80) ?? 24;
    if (b.palette !== undefined) {
      const text = Array.isArray(b.palette) ? b.palette.join(" ") : String(b.palette), own = BUILTIN_PALETTES.find(q => q.id === text || low(q.name) === low(text)), list = own ? own.colors : parseHexList(text);
      if (!text || text === "auto") Object.assign(p, { palette: null, paletteId: "auto", customPalette: "" }); else if (!list.length) throw fail(400, `palette 要是颜色（"#1a1c2c #5d275d …"）、auto，或者：${BUILTIN_PALETTES.map(q => q.id).join("、")}`); else Object.assign(p, { palette: list, paletteId: own ? own.id : "custom", customPalette: own ? "" : list.map(c => `#${String(c).replace("#", "")}`).join(" ") });
    }
    if (b.background !== undefined) p.bg = b.background === "keep" ? "none" : "auto";
    if (b.background_tolerance !== undefined) p.bgTolerance = int(b.background_tolerance, 5, 120) ?? 40;
    if (b.remove_single_pixels !== undefined) p.orphans = Boolean(b.remove_single_pixels);
    if (b.outline !== undefined) { p.outline = b.outline ? "add" : "none"; p.outlineColor = COLOR.test(b.outline) ? String(b.outline).replace("#", "") : "auto"; }
    if (b.trim !== undefined) p.trim = Boolean(b.trim);
    if (b.canvas !== undefined) { if (b.canvas !== null && !(Array.isArray(b.canvas) && b.canvas.length === 2 && b.canvas.every(v => int(v, 1, 1024) === v))) throw fail(400, "canvas 要是 [宽, 高]，或者 null"); p.canvas = b.canvas; }
    if (b.align !== undefined) p.align = b.align === "bottom" ? "bottom" : "center";
    const r = worked("pixels", from.rgba, from.w, from.h, p);
    ({ grid, info } = r); im = r; params = p;
    if (!r.w || !r.palette.length) throw fail(422, "整理完什么都不剩了：背景容差太大，或者原图是空的。background_tolerance 调小，或者 background: \"keep\"");
    if (grid.found === false && p.pixelSize === "auto") notes.push(`没找到明显的像素格子，先按横向 ${p.fallbackWidth} 格切的。用 height 说人物要多少像素高，或者用 pixel_size 说原图里一个像素多宽`);
    if (r.w > 256 || r.h > 256) notes.push("结果很大，可能像素大小找错了：用 height 或 pixel_size 说清楚");
    // fewer cells than the picture's own pixels: that is shrinking it, thin outlines can fall away on any side
    if (p.pixelSize !== "auto" && p.outline !== "add") { const own = estimatePitchByRuns(from.rgba, from.w, from.h); if (own >= 2 && p.pixelSize > own * 1.15) notes.push(`比原图自己的像素粗 ${(p.pixelSize / own).toFixed(1)} 倍（原图一格约 ${own.toFixed(1)}），等于把图缩小了：细的描边可能会丢。要保住描边：不传 height / pixel_size（按原图自己的格子），或者加 outline: true 补一圈`); }
  }
  let rgba = Uint8ClampedArray.from(im.rgba), edited = Boolean(src.clean && !changed && src.meta.edited), { w, h } = im;
  if (b.mirror) rgba = C.mirrorFrame({ rgba, w, h, ax: 0, by: 0 }).rgba;
  if (b.paint !== undefined) { const n = painted(b.paint, w, h, (p, i) => { const c = p.color; if (c === "" || c === null || c === "none") { rgba[i * 4 + 3] = 0; return; } if (!COLOR.test(c || "")) throw fail(400, `paint 的 color 要是 "#rrggbb"，空的字 "" 是擦掉`); rgba.set([...hexToRgb(String(c)), 255], i * 4); }); if (!n) notes.push("paint 的地方都在图外面，什么都没画"); edited = true; }
  return kept(ctx, { rgba, w, h }, { ...src.meta, from: src.clean ? src.meta.from || null : src.id, params, edited, mirrored: Boolean(b.mirror) !== Boolean(src.clean && !changed && src.meta.mirrored) }, notes, { grid, info });
}

function kept(ctx, im, meta, notes = [], { grid = null, info = null } = {}) {
  const pal = C.paletteOf(im.rgba), f = C.frameFromRegion(im.rgba, im.w, im.h);
  if (!f) throw fail(422, "图是空的");
  let solid = 0;
  for (let i = 3; i < f.rgba.length; i += 4) if (f.rgba[i] >= 128) solid++;
  if (!meta.fill && solid > 0.93 * f.w * f.h) notes.push("几乎整个方框都是实的：背景可能没去掉。试试 background_tolerance 大一点");
  const palette = pal.map(c => (Array.isArray(c) ? c.map(v => v.toString(16).padStart(2, "0")).join("") : String(c).replace("#", ""))), { at: _, ...rest } = meta, v = worked("ruler", im), id = keepClean(ctx, im, { ...rest, palette });
  return { picture: id, w: im.w, h: im.h, content: { w: f.w, h: f.h }, colors: palette.length, palette: palette.slice(0, 32), notes, ...(grid ? { pixel_size: grid.pitchX ? Math.round(100 * grid.pitchX) / 100 : null, background: info?.backgroundColor || null } : {}), png: b64(v.png) };
}

// ─── front, back and the others ────────────────────────────────────────────────

const LOOKS = { down: "to the viewer (front)", up: "away (back)", left: "left", right: "right", down_right: "front, half right", down_left: "front, half left", up_right: "back, half right", up_left: "back, half left" };

function directionsView(ctx, a) {
  const s = directionsOf(ctx, a.id), set = Object.keys(C.DIRECTIONS).filter(d => s.frames[d]?.f), cv = set.length ? C.canvasFor(set.map(d => s.frames[d].f)) : null;
  return { views: s.settings.directions, have: set.map((d, i) => ({ n: i + 1, direction: d, looks: LOOKS[d], mirrored: s.frames[d].mirrored })), ...(cv ? { png: b64(worked("frameSheet", { frames: set.map(d => C.placeFrame(s.frames[d].f, cv).rgba), w: cv.w, h: cv.h, cx: cv.cx, base: cv.base }).png) } : {}) };
}
/** 「让 AI 画朝右的定稿（脚朝前）」 of the character page: the side view is drawn again from his design, both feet pointing forward; the skeleton is cut from it */
async function drawRight(ctx, a, b, now) {
  if (b.draw.length > 1 || b.pictures) throw fail(400, "right 是骨骼用的站立图，单独画：draw: [\"right\"]。别的方向再画一次");
  const ver = a.versions.find(v => v.v === a.current) || a.versions.at(-1), im = decodePng(fs.readFileSync(path.join(now.dir, ver.file))), concept = C.frameFromRegion(im.rgba, im.w, im.h), f = now.frames.right?.f, mine = f && !(f.w === concept.w && f.h === concept.h && Buffer.from(f.rgba).equals(Buffer.from(concept.rgba)));
  const style = choose(ctx.loadStyles(), b.style, "风格"), settings = { ...now.settings, note: typeof b.note === "string" ? b.note : now.settings.note }, prompt = D.directionPrompt("right", { settings, prompts: { ...C.DEFAULT_PROMPTS, ...(now.work.prompts?.version === C.PROMPTS_VERSION ? now.work.prompts : {}) }, style, height: concept.by + 1 }), pick = pickService(ctx, b.service, b.model);
  if (b.dry === true) return { dry: true, count: 1, service: one(pick.service.name), model: pick.model, prompts: [{ d: "right", prompt }] };
  if (mine && b.replace_drawn !== true) throw fail(409, "朝右的图是另外画的（不是直接用的定稿），换掉就没有了。先问用户，他同意了再带 replace_drawn: true", { drawn: ["right"] });
  // (before the order: his own parts are not to get lost afterwards)
  const cut = f ? await cutState(ctx, a.id) : null;
  if (cut?.own && b.replace_edited !== true && b.replace_drawn !== true) throw fail(409, "部件是用户自己分过、改过的，换了站立图要重新分。先问他，他同意了再带 replace_drawn: true", { edited: true });
  return start(async () => {
    const q = await drawImages(ctx, { prompt, n: 1, size: settings.size === "fit" ? C.sizeForGrid({ cols: 1, rows: 1 }) : settings.size, refImages: [dataUrl(enlarge(D.solidRef(C.placeFrame(concept, C.canvasFor([concept], 4)), settings.bg), 512))], service: pick.service.id, model: pick.model, transparent: settings.bg === "transparent", meta: { subject: `${one(a.name)}：朝右`, kind: a.kind } }), file = q.images[0]?.file;
    if (!file) throw fail(502, `没画成：${q.errors.join("；")}`);
    const p = picture(ctx, file), s = worked("strip", p.rgba, p.w, p.h, { count: 1, rows: 1, cols: 1, ...D.procOpts(settings, C.paletteOf(concept.rgba), concept.by + 1), matchHeight: false }), g = s.frames[0];
    const r = await replaced(ctx, { replace: a.id, picture: keepClean(ctx, { rgba: g.rgba, w: g.w, h: g.h }, { from: file, kind: a.kind }), replace_edited: true }, { stand: true });
    return { ...directionsView(ctx, a), id: a.id, name: a.name, rev: r.rev, undo: r.undo, text: r.text, notes: [...(s.warnings || []), ...r.notes], paid: 1, got: [file], errors: [], service: one(pick.service.name), model: pick.model };
  }, b.wait_ms);
}

/** new: { direction: { frame, rawFile, prompt, warnings } } → written, with the mirrored ones and as high as the side view */
async function putDirections(ctx, a, count, fresh) {
  const { dir, work, settings, frames } = directionsOf(ctx, a.id), set = C.DIRECTION_SETS[count], right = frames.right?.f, notes = [], all = { ...fresh };
  for (const [d, v] of Object.entries(all)) if (right && d !== "right" && Math.abs(v.frame.h - right.h) > 0.05 * right.h) { notes.push(`「${C.DIRECTIONS[d].name}」比侧面${v.frame.h > right.h ? "高" : "矮"}（${v.frame.h} → ${right.h} 像素），已缩放成一样高`); v.frame = C.scaleFrame(v.frame, right.h / v.frame.h); }
  for (const d of set) { const src = D.mirrorSource(d, set, settings.mirror), f = src && (all[src]?.frame || frames[src]?.f); if (f && (all[src] || !frames[d])) all[d] = { frame: C.mirrorFrame(f), mirrored: true, warnings: [] }; }
  const names = Object.keys(all), files = [path.join(dir, "char", "work.json"), ...names.map(d => path.join(dir, "char", `dir_${d}.png`))], info = { id: a.id, name: a.name, what: "asset", text: `给「${a.name}」加了方向：${names.map(d => C.DIRECTIONS[d].name).join("、")}` };
  const { n } = await undoable(ctx, files, info, () => {
    const next = { ...(work.directions || {}) };
    for (const d of names) { const v = all[d], cv = C.canvasFor([v.frame]), im = C.placeFrame(v.frame, cv), file = `char/dir_${d}.png`; fs.mkdirSync(path.join(dir, "char"), { recursive: true }); fs.writeFileSync(path.join(dir, file), encodePng(im.w, im.h, im.rgba)); next[d] = { rawFile: v.rawFile || null, mirrored: Boolean(v.mirrored), warnings: v.warnings || [], status: "done", error: "", cx: cv.cx, base: cv.base, ...(v.prompt ? { prompt: v.prompt } : {}), file }; }
    fs.writeFileSync(path.join(dir, "char", "work.json"), JSON.stringify({ ...work, settings: { ...(work.settings || { v: 3 }), directions: count }, directions: next, updatedAt: new Date().toISOString() }, null, 2));
  });
  noteChange({ by: "mcp", ...info, rev: revOf(dir), undo: n });
  return { id: a.id, name: a.name, text: info.text, undo: n, notes, rev: revOf(dir), ...directionsView(ctx, a) };
}

// ─── the cut ───────────────────────────────────────────────────────────────────

const HUES = [[230, 80, 80], [80, 160, 240], [90, 200, 110], [240, 190, 60], [180, 100, 230], [60, 200, 200], [240, 130, 50], [150, 180, 60], [240, 120, 190], [110, 120, 230], [190, 140, 90], [130, 220, 170], [200, 200, 210], [160, 60, 100], [60, 120, 110]];
function cutView(s) {
  const { stand, kind, labels, joints } = s, { w, h } = stand, rgba = new Uint8ClampedArray(w * h * 4), sum = new Map();
  for (let i = 0; i < w * h; i++) { const v = labels[i]; if (!v) continue; const c = HUES[(v - 1) % HUES.length], l = 0.55 + 0.45 * (0.3 * stand.rgba[i * 4] + 0.59 * stand.rgba[i * 4 + 1] + 0.11 * stand.rgba[i * 4 + 2]) / 255; rgba.set([c[0] * l, c[1] * l, c[2] * l, 255], i * 4); const q = sum.get(v) || sum.set(v, []).get(v); q.push(i); }
  // (the number stands on a pixel of the part, as near to its middle as there is one)
  const texts = [...sum].map(([v, px]) => { const mx = px.reduce((a, i) => a + i % w, 0) / px.length, my = px.reduce((a, i) => a + Math.floor(i / w), 0) / px.length, i = px.reduce((a, b) => (Math.hypot(a % w - mx, Math.floor(a / w) - my) <= Math.hypot(b % w - mx, Math.floor(b / w) - my) ? a : b)); return { x: i % w + 0.5, y: Math.floor(i / w) + 0.5, n: v }; });
  const marks = Object.values(joints).filter(Boolean).map(j => ({ x: j.x, y: j.y })), P = v => Math.floor(v);
  return {
    png: b64(worked("ruler", stand, { panels: [{ rgba }], marks, texts }).png), size: [w, h],
    parts: kind.parts.map((p, i) => { const px = sum.get(i + 1); return px ? { n: i + 1, id: p.id, name: p.name, z: s.rig?.parts.find(q => q.id === p.id)?.z ?? null, pixels: px.length, box: [Math.min(...px.map(k => k % w)), P(px[0] / w), Math.max(...px.map(k => k % w)), P(px.at(-1) / w)] } : null; }).filter(Boolean),
    missing: kind.parts.filter((_, i) => !sum.has(i + 1)).map(p => ({ id: p.id, name: p.name })),
    joints: Object.fromEntries(kind.joints.filter(j => joints[j.id]).map(j => [j.id, [P(joints[j.id].x), P(joints[j.id].y)]]))
  };
}
const placeOf = (s, u) => { const { w } = s.stand, xs = u.px.map(i => i % w), ys = u.px.map(i => Math.floor(i / w)); return { text: u.text, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; };

const cleaned = (ctx, v) => { const src = pic(ctx, v); return src.clean ? src : picture(ctx, clean(ctx, { picture: src.id }).picture); };
/** the standing picture of a character: what the page does with one direction */
function standFile(dir, im) {
  const f = C.frameFromRegion(im.rgba, im.w, im.h), cv = C.canvasFor([f]), s = C.placeFrame(f, cv);
  fs.mkdirSync(path.join(dir, "char"), { recursive: true });
  fs.writeFileSync(path.join(dir, "char", "dir_right.png"), encodePng(s.w, s.h, s.rgba));
  return { f, cx: cv.cx, base: cv.base };
}

/** another picture for something that is there. A character keeps its actions; the parts are cut from the new picture, with his corrections when it has the same size */
async function replaced(ctx, b, { stand = false } = {}) {
  const a = assetOf(ctx, b.replace);
  if (!a) throw fail(404, `素材库里没有「${one(b.replace).slice(0, 40)}」`);
  const src = cleaned(ctx, b.picture), dir = ctx.store.assetDir(a.id), name = one(a.name), im = { rgba: b.faces === "left" ? C.mirrorFrame({ ...src, ax: 0, by: 0 }).rgba : src.rgba, w: src.w, h: src.h }, f = C.frameFromRegion(im.rgba, im.w, im.h), m = src.meta, work = path.join(dir, "char", "work.json"), person = fs.existsSync(path.join(dir, "char", "dir_right.png")), now = person ? await cutState(ctx, a.id) : null;
  const same = now && f.w === now.stand.w && f.h === now.stand.h, sliced = Boolean(now?.labels), notes = [];
  if (sliced && !same && now.own && b.replace_edited !== true) throw fail(409, `新图的大小不一样（${now.stand.w}×${now.stand.h} → ${f.w}×${f.h}），用户自己分过的部件用不上了，要重新分。先问他，他同意了再带 replace_edited: true`, { edited: true });
  if (now?.rig && !sliced) notes.push("骨骼是用部件图做的，没有跟着换：要换就再用 cut_skeleton");
  const placed = f && C.placeFrame(f, C.canvasFor([f])), cutBy = () => ({ body: now.kind.id, ...(same ? { joints: now.joints, labels: Buffer.from(now.labels).toString("base64") } : {}) });
  if (sliced) await cutAhead(ctx, a.id, cutBy(), C.frameFromRegion(placed.rgba, placed.w, placed.h));
  const had = filesIn(dir), info = { id: a.id, name, what: person ? "rig" : "asset", text: stand ? `给「${name}」画了朝右的定稿（脚朝前）` : `给「${name}」换了一张图` };
  const { n, out } = await undoable(ctx, had, info, async () => {
    // (stand: only the picture that moves. What he designed stays as it is)
    if (!stand) ctx.store.addVersion(a.id, encodePng(im.w, im.h, im.rgba), m.from || null, { w: im.w, h: im.h, params: m.params ? { ...m.params, edited: Boolean(m.edited) } : null, palette: m.palette || C.paletteOf(im.rgba), note: one(b.note || "") });
    let cut = null;
    if (person) {
      const s = standFile(dir, im), w = readJson(work, {});
      fs.writeFileSync(work, JSON.stringify({ ...w, directions: { ...(w.directions || {}), right: { ...(w.directions?.right || {}), rawFile: m.from || null, mirrored: false, warnings: [], status: "done", error: "", cx: s.cx, base: s.base, file: "char/dir_right.png" } }, updatedAt: new Date().toISOString() }, null, 2));
      if (sliced) { cut = await cutStand(ctx, a.id, cutBy()); orderParts(ctx, a.id, Object.fromEntries(now.rig.parts.map(p => [p.id, p.z]))); }
      const others = Object.keys(w.directions || {}).filter(d => !["right", "left"].includes(d) && w.directions[d]?.file), drawn = Object.entries(w.cells || {}).filter(([, c]) => c.file && c.mode !== "rig").map(([k]) => k);
      if (others.length) notes.push(`别的方向（${others.map(d => C.DIRECTIONS[d]?.name || d).join("、")}）还是旧的样子`);
      if (drawn.length) notes.push(`另外画的动画（${drawn.slice(0, 8).join("、")}）还是旧的样子`);
    }
    return { cut, files: filesIn(dir).filter(x => !had.includes(x)) };
  });
  noteChange({ by: "mcp", ...info, rev: person ? revOf(dir) : null, undo: n });
  return { id: a.id, name, kind: a.kind, character: person, replaced: true, w: im.w, h: im.h, undo: n, twins: 0, text: info.text, notes, ...(out.cut ? { recut: same ? "same" : "new" } : {}), rev: person ? revOf(dir) : null, png: b64((await ask("ruler", { rgba: im.rgba, w: im.w, h: im.h })).png) };
}

const filesIn = dir => { try { return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath ?? e.path, e.name)); } catch { return []; } };

// ─── frame by frame ────────────────────────────────────────────────────────────

const deg = v => Math.round(10 * v) / 10, MAX_FRAMES = 60;
/** halfway between two poses, every angle the short way round */
function between(a, b) {
  const mid = (p, q) => (p + q) / 2, turn = (p, q) => p + (((q - p) % 360 + 540) % 360 - 180) / 2, keys = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])], z = { x: 0, y: 0 };
  return cleanPose({ x: Math.round(mid(a.x || 0, b.x || 0)), y: Math.round(mid(a.y || 0, b.y || 0)), rot: Object.fromEntries(keys(a.rot, b.rot).map(k => [k, turn(a.rot?.[k] || 0, b.rot?.[k] || 0)])), shift: Object.fromEntries(keys(a.shift, b.shift).map(k => [k, { x: mid((a.shift?.[k] || z).x, (b.shift?.[k] || z).x), y: mid((a.shift?.[k] || z).y, (b.shift?.[k] || z).y) }])), bend: a.bend, size: a.size, weaponBehind: a.weaponBehind, weaponAt: a.weaponAt, weaponFlip: a.weaponFlip, look: a.look, lookOwn: a.lookOwn });
}
/** which kind of motion an action is, for the feet (shared/feet.js) */
const feetAct = (ctx, kind, x, t) => (["walk", "idle", "swing", "death"].includes(t) ? t : (t && isMotionKey(t) && readMotion(ctx.DATA_DIR, t, kind.id)?.kind) || x.template || "other");
/** list: [{ pose, from }] (from: which frame of before it is), changed in place. how: { act, loop } */
function change(list, c, rig, kind, how) {
  const N = list.length, nth = (v, what = "frame") => { if (!Number.isInteger(v) || v < 1 || v > list.length) throw fail(400, `${what} 要是 1 到 ${list.length}（现在有 ${list.length} 帧）`); return v - 1; }, copy = f => ({ pose: structuredClone(f.pose), from: f.from }), names = () => rig.parts.map(p => p.id).join("、");
  if (!c || typeof c !== "object") throw fail(400, "changes 里每一项都要是 { do: … }");
  switch (c.do) {
    case "pose": {
      const which = c.frame === "all" ? list.map((_, i) => i + 1) : Array.isArray(c.frame) ? c.frame : [c.frame], add = c.set !== true;
      for (const n of which) {
        const p = list[nth(n)].pose, pair = (v, k) => { if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) throw fail(400, `${k} 要是 [x, y]，单位是像素，y 往下是正`); return v; };
        if (c.move !== undefined) { const [x, y] = pair(c.move, "move"); p.x = (add ? p.x || 0 : 0) + x; p.y = (add ? p.y || 0 : 0) + y; }
        for (const [key, of] of [["turn", "rot"], ["shift", "shift"]]) for (const [part, v] of Object.entries(c[key] && typeof c[key] === "object" ? c[key] : {})) {
          // (the weapon in the hand turns at the wrist)
          const id = of === "rot" && rig.grip && ["weapon", "武器", "手腕"].includes(part) ? "weapon" : rig.parts.find(q => q.id === part || kind.info.get(q.id)?.name === part)?.id;
          if (!id) throw fail(400, `没有部件「${part.slice(0, 40)}」。有：${names()}`);
          p[of] ||= {};
          if (of === "rot") { if (!Number.isFinite(v)) throw fail(400, `turn.${part} 要是度数`); p.rot[id] = (add ? p.rot[id] || 0 : 0) + v; } else { const [x, y] = pair(v, `shift.${part}`), was = add && p.shift[id] ? p.shift[id] : { x: 0, y: 0 }; p.shift[id] = { x: was.x + x, y: was.y + y }; }
        }
        if (typeof c.weapon_behind === "boolean") { if (c.weapon_behind) p.weaponBehind = true; else delete p.weaponBehind; }
        // the weapon moved away from the hand (whole pixels), mirrored on this frame
        if (c.weapon_offset !== undefined) { const [x, y] = pair(c.weapon_offset, "weapon_offset"), was = add ? p.weaponAt || { x: 0, y: 0 } : { x: 0, y: 0 }, at = { x: Math.round(was.x + x), y: Math.round(was.y + y) }; if (at.x || at.y) p.weaponAt = at; else delete p.weaponAt; }
        if (typeof c.weapon_flip === "boolean") { if (c.weapon_flip) p.weaponFlip = true; else delete p.weaponFlip; }
      }
      break;
    }
    case "feet": {
      const mode = { auto: "auto", as_drawn: "still", forward: "side" }[c.feet], which = c.frame === undefined || c.frame === "all" ? list.map((_, i) => i) : (Array.isArray(c.frame) ? c.frame : [c.frame]).map(v => nth(v));
      if (!mode) throw fail(400, "feet 要是 auto、as_drawn 或 forward");
      if (!F.feetOf(rig).some(f => f.side)) throw fail(400, F.missing(rig).length ? "这个人物还没有朝前的脚：先用 cut_skeleton 的 feet 做" : "这个人物的脚本来就朝前，或者没有脚");
      const auto = autoLook(rig, list.map(f => f.pose), how);
      for (const i of which) list[i].pose = F.setMode(rig, list[i].pose, mode, auto[i]);
      break;
    }
    case "copy": { const i = nth(c.frame), to = c.to === undefined ? i + 1 : nth(c.to, "to"); if (c.over === true) list[to] = copy(list[i]); else list.splice(to, 0, copy(list[i])); break; }
    case "insert": { const i = nth(c.frame), next = list[i + 1] || list[c.loop === false ? i : 0]; list.splice(i + 1, 0, { pose: between(list[i].pose, next.pose), from: list[i].from }); break; }
    case "delete": { const which = [...new Set((Array.isArray(c.frame) ? c.frame : [c.frame]).map(v => nth(v)))].sort((a, b) => b - a); if (which.length >= N) throw fail(400, "至少要留一帧"); for (const i of which) list.splice(i, 1); break; }
    case "move": { const i = nth(c.frame), to = nth(c.to, "to"), [f] = list.splice(i, 1); list.splice(to, 0, f); break; }
    case "mirror_order": list.reverse(); break;
    default: throw fail(400, `do 要是 pose、feet、copy、insert、delete、move、mirror_order 里的一个，不是「${String(c.do).slice(0, 30)}」`);
  }
  if (list.length > MAX_FRAMES) throw fail(400, `最多 ${MAX_FRAMES} 帧`);
}
const poseText = p => ({ ...(p.x || p.y ? { move: [deg(p.x || 0), deg(p.y || 0)] } : {}), turn: Object.fromEntries(Object.entries(p.rot || {}).filter(([, v]) => Math.abs(v) >= 0.5).map(([k, v]) => [k, Math.round(v)])), ...(p.shift && Object.keys(p.shift).length ? { shift: Object.fromEntries(Object.entries(p.shift).map(([k, v]) => [k, [deg(v.x), deg(v.y)]])) } : {}), ...(p.weaponBehind ? { weapon_behind: true } : {}), ...(p.weaponAt && (p.weaponAt.x || p.weaponAt.y) ? { weapon_offset: [p.weaponAt.x, p.weaponAt.y] } : {}), ...(p.weaponFlip ? { weapon_flip: true } : {}), ...(p.look && Object.keys(p.look).length ? { feet: "forward" } : {}) });

// ─── routes ────────────────────────────────────────────────────────────────────

export const GET = {
  making(ctx) {
    const p = ctx.loadPresets(), raw = ctx.store.paths.raw;
    let services = ctx.store.readServices().map(s => ({ name: one(s.name), ready: Boolean(s.apiKey && s.models?.length), models: (s.models || []).slice(0, 30) })), usual = null;
    try { const u = pickService(ctx); usual = { service: one(u.service.name), model: u.model }; } catch { /* none */ }
    return {
      kinds: kindsOf(p).map(k => ({ id: k.id, name: one(k.name), size: k.size, character: isCharacterKind(p, k.id) })), views: p.views.map(v => ({ id: v.id, name: one(v.name) })), backgrounds: p.backgrounds.map(v => ({ id: v.id, name: one(v.name) })), image_sizes: p.imageSizes.filter(Boolean),
      styles: ctx.loadStyles().map(s => ({ id: s.id, name: one(s.name), mine: s.scope === "mine", colors: s.palette.length, pictures: s.refs.length })), palettes: BUILTIN_PALETTES.map(q => ({ id: q.id, name: q.name })), services, usual,
      bodies: KINDS.map(k => ({ id: k.id, name: k.name, about: k.about })),
      pictures: fs.readdirSync(raw).filter(f => /^r\d{8}_[0-9a-f]{8}\.(png|jpg|webp)$/.test(f)).map(f => [f, fs.statSync(path.join(raw, f)).mtimeMs]).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([f, t]) => { let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(ctx.DATA_DIR, "mcp", "pictures", `${f}.json`), "utf8")); } catch { /* from the page */ } if (m.png) return null; return { picture: f, at: new Date(t).toISOString(), subject: one(m.subject || "") }; }).filter(Boolean).slice(0, 10)
    };
  },
  async cut(ctx, q) {
    const a = find(ctx.store, q.get("who")), s = await cutState(ctx, a.id), rev = revOf(ctx.store.assetDir(a.id));
    if (!s.labels) return { id: a.id, name: a.name, rev, body: s.kind.id, body_name: s.kind.name, none: true, size: [s.stand.w, s.stand.h], png: b64(worked("ruler", s.stand).png) };
    return { id: a.id, name: a.name, rev, body: s.kind.id, body_name: s.kind.name, by_hand: Boolean(s.own), ...cutView(s), problems: worked("cutProblems", s.kind.id, s.stand, s.labels, s.joints).map(u => placeOf(s, u)) };
  }
};

const OWN = {
  async generate(ctx, b) {
    if (!String(b.subject || "").trim() && !String(b.prompt || "").trim()) throw fail(400, "要说画什么（subject）");
    const o = order(ctx, b), n = b.count === undefined ? 1 : b.count, refs = Array.isArray(b.references) ? b.references : [];
    if (!Number.isInteger(n) || n < 1 || n > 4) throw fail(400, "count 要是 1 到 4：一次最多 4 张，要更多就再来一次");
    if (refs.length > 4) throw fail(400, "references 最多 4 张");
    const pick = pickService(ctx, b.service, b.model), given = refs.map(r => reference(ctx, r)), meta = { ...metaOf(o, b), source: { style: o.style?.name || "" } };
    if (b.dry === true) return { prompt: o.prompt, service: one(pick.service.name), model: pick.model, count: n, size: o.size, references: given.length + styleRefs(ctx, o.style).length };
    return start(async j => {
      const r = await drawImages(ctx, { prompt: o.prompt, n, size: o.size, refImages: [...styleRefs(ctx, o.style), ...given], service: pick.service.id, model: pick.model, transparent: o.form.bg === "transparent", meta });
      const images = r.images.map(im => ({ picture: im.file, w: im.w, h: im.h, ...(im.unreadable ? { unreadable: true } : { png: b64(im.png) }) })), out = { images, character: o.person, service: one(r.service), model: r.model, asked: r.asked, got: r.got, errors: r.errors.map(e => String(e).slice(0, 300)), note: r.note, prompt: o.prompt, seconds: Math.round((Date.now() - j.at) / 1000) };
      // one picture: what it becomes when nothing is said
      if (images.length === 1 && images[0].png) try { out.cleaned = await calmly(() => clean(ctx, { picture: images[0].picture })); } catch (err) { out.cleaned_error = err.message; }
      return out;
    }, b.wait_ms);
  },
  generated: (ctx, b) => waitFor(String(b.job || "")),

  import(ctx, b) {
    const p = ctx.loadPresets(), kind = choose(kindsOf(p), b.kind, "素材类型", p.kinds.find(k => k.id === "character")), style = choose(ctx.loadStyles(), b.style, "风格"), form = formFor(p, kind, {});
    let buf;
    if (b.pixels) {
      // drawn in letters: one row of text per row of pixels
      const { rows, colors } = b.pixels;
      if (!Array.isArray(rows) || !rows.length || !rows.every(r => typeof r === "string") || !colors || typeof colors !== "object") throw fail(400, 'pixels 要是 { rows: ["..aab", …], colors: { "a": "#rrggbb" } }');
      const lines = rows.map(r => Array.from(r)), w = Math.max(...lines.map(r => r.length)), h = lines.length;
      if (!w || w > 256 || h > 256) throw fail(400, `${w}×${h}：最大 256×256`);
      const rgba = new Uint8ClampedArray(w * h * 4);
      lines.forEach((r, y) => r.forEach((ch, x) => { if (ch === "." || ch === " ") return; const c = Object.hasOwn(colors, ch) ? colors[ch] : null; if (!COLOR.test(c || "")) throw fail(400, `第 ${y + 1} 行第 ${x + 1} 个字「${ch}」在 colors 里没有颜色（"." 和空格是透明）`); rgba.set([...hexToRgb(c), 255], (y * w + x) * 4); }));
      if (!rgba.some((v, i) => i % 4 === 3 && v)) throw fail(400, "图是空的");
      buf = encodePng(w, h, rgba);
    } else { buf = typeof b.png === "string" ? dataUrlToBuffer(b.png) : null; if (!buf) throw fail(400, "没有图"); }
    const meta = { kind: kind.id, subject: String(b.subject || "").slice(0, 2000), ...form, fill: Boolean(kind.fill || kind.id === "tile"), style: style ? { name: style.name, palette: style.palette } : null, source: { imported: true } };
    const r = keepPicture(ctx, buf, meta), out = { picture: r.file, w: r.w, h: r.h, real_pixels: Math.max(r.w, r.h) <= REAL, character: isCharacterKind(p, kind.id), ...(Math.max(r.w, r.h) <= REAL ? {} : { png: b64(r.png) }) };
    try { out.cleaned = clean(ctx, { picture: r.file }); } catch (err) { out.cleaned_error = err.message; }
    return out;
  },

  cleanup: (ctx, b) => clean(ctx, b),

  async save(ctx, b) {
    if (b.replace !== undefined) return replaced(ctx, b);
    const name = one(b.name), p = ctx.loadPresets();
    if (!name) throw fail(400, "要给它起个名字（name）");
    const src = cleaned(ctx, b.picture), m = src.meta, kind = choose(kindsOf(p), b.kind ?? m.kind, "素材类型", p.kinds.find(k => k.id === "character")), person = isCharacterKind(p, kind.id), { store } = ctx;
    if (b.faces !== undefined && !["left", "right"].includes(b.faces)) throw fail(400, "faces 要是 right 或 left：这张图脸朝哪边");
    let { rgba, w, h } = src;
    if (person && b.faces === "left") rgba = C.mirrorFrame({ rgba, w, h, ax: 0, by: 0 }).rgba;
    const twins = store.listAssets("").filter(a => low(one(a.name)) === low(name)).length, info = { id: null, name, what: "asset", text: `存了${person ? "新人物" : "新素材"}「${name}」` };
    const { n, out } = await undoable(ctx, [], info, () => {
      const a = store.createAsset({ name, tags: Array.isArray(b.tags) ? b.tags : [], kind: kind.id, pivot: person ? "bottom" : m.pivot || kind.pivot, prompt: m.subject || "", finalPrompt: m.finalPrompt || "", source: m.source || null, params: m.params ? { ...m.params, edited: Boolean(m.edited) } : null, palette: m.palette || [] }, encodePng(w, h, rgba), m.from || null, { w, h });
      const dir = store.assetDir(a.id);
      if (person) {
        const cv = standFile(dir, { rgba, w, h });
        fs.writeFileSync(path.join(dir, "char", "work.json"), JSON.stringify({ settings: { v: 3, directions: 1 }, actions: [], prompts: {}, directions: { right: { rawFile: m.from || null, mirrored: false, warnings: [], status: "done", error: "", cx: cv.cx, base: cv.base, file: "char/dir_right.png" } }, cells: {}, updatedAt: new Date().toISOString() }, null, 2));
      }
      return { id: a.id, files: filesIn(dir), info: { id: a.id } };
    });
    noteChange({ by: "mcp", ...info, id: out.id, undo: n });
    return { id: out.id, name, kind: kind.id, character: person, w, h, undo: n, twins, text: info.text, png: b64((await ask("ruler", { rgba, w, h })).png) };
  },

  async frames(ctx, b) {
    const a = find(ctx.store, b.who), x = actionOf(ctx, a.id, b.action), ready = await figureOf(ctx, a.id), p = posesFor(ctx, ready, x.id), { kind, rig } = ready, dir = ctx.store.assetDir(a.id), old = ready.rigJson.anims?.[x.id] || null;
    if (!p.poses) throw fail(400, `「${x.name}」还没有动作，先用 set_action 给它一个`);
    const show = async (now, more) => { const q = posesFor(ctx, now, x.id); return { id: a.id, name: a.name, rev: revOf(dir), action: { id: x.id, name: x.name, frames: q.poses.length, fps: q.fps, loop: q.loop }, poses: q.poses.map(poseText), parts: rig.parts.map(k => ({ id: k.id, name: kind.info.get(k.id)?.name || k.id, on: k.parent || null })), edited_by_user: editedByHand(now, x.id), ...more, ...await motionPicture(ctx, a.id, now, { ...q, fx: now.rigJson.anims?.[x.id]?.fx || [] }) }; };
    const changes = Array.isArray(b.changes) ? b.changes.slice(0, 300) : [], fps = b.fps === undefined ? p.fps : int(b.fps, 1, 60), loop = typeof b.loop === "boolean" ? b.loop : p.loop;
    if (!fps) throw fail(400, "fps 要是 1 到 60");
    if (!changes.length && b.fps === undefined && b.loop === undefined) return show(ready, { looked: true });
    if (editedByHand(ready, x.id) && b.replace_edited !== true) throw fail(409, `「${x.name}」的帧是用户自己改过的。先问他，他同意了再带 replace_edited: true`, { edited: true });
    const list = p.poses.map((pose, i) => ({ pose: cleanPose(pose), from: i }));
    changes.forEach((c, i) => { try { change(list, c, rig, kind, { act: feetAct(ctx, kind, x, old?.template ?? x.template), loop }); } catch (err) { if (err.status) err.message = `第 ${i + 1} 个改动：${err.message}`; throw err; } });
    // (an effect stays with its frame; its frame is gone: with the one that is there now)
    const at = f => { const i = list.findIndex(q => q.from === f); if (i >= 0) return i; const n = list.findIndex(q => q.from > f); return n >= 0 ? n : list.length - 1; }, fx = (old?.fx || []).map(f => ({ ...f, frame: at(f.frame) }));
    const posed = changes.length ? { frames: list.map(q => q.pose), own: true, ai: true } : { frames: p.poses, own: old?.own ?? false, ...(old?.ai ? { ai: true } : {}) }, text = changes.length ? `改了「${x.name}」的帧（${p.poses.length === list.length ? `${list.length} 帧` : `${p.poses.length} → ${list.length} 帧`}）` : `改了「${x.name}」的速度`, info = { id: a.id, name: a.name, what: "action", act: x.id, actName: x.name, text };
    const { n, out } = await undoable(ctx, [path.join(dir, "char", "rig", "rig.json")], info, () => { const c = changeAction(ctx, a.id, x.id, () => ({ template: old?.template ?? x.template, fps, loop, v: old?.v ?? kind.templateVersion, ...posed, ...(fx.length ? { fx } : {}) }), { base: b.base }); return { ...c, info: { actAfter: readJson(path.join(dir, "char", "rig", "rig.json"), {}).anims?.[x.id] || null } }; });
    noteChange({ by: "mcp", ...info, rev: out.rev, undo: n });
    const next = await figureOf(ctx, a.id);
    await posesAhead(ctx, next, [x.id]);
    return show(next, { text, undo: n });
  },

  async directions(ctx, b) {
    const a = find(ctx.store, b.who), now = directionsOf(ctx, a.id), count = b.views === undefined ? (now.settings.directions > 1 ? now.settings.directions : 4) : b.views;
    if (Array.isArray(b.draw) && b.draw.includes("right")) return drawRight(ctx, a, b, now);
    if (![4, 8].includes(count)) throw fail(400, "views 要是 4 或 8");
    const set = C.DIRECTION_SETS[count], given = b.pictures && typeof b.pictures === "object" ? Object.entries(b.pictures) : [], need = C.directionsToGenerate(set, now.settings.mirror), missing = need.filter(d => !now.frames[d]?.f), draw = Array.isArray(b.draw) ? b.draw : [];
    for (const d of [...given.map(([k]) => k), ...draw]) if (!set.includes(d)) throw fail(400, `没有方向「${String(d).slice(0, 20)}」。${count} 个方向是：${set.join("、")}`);
    if (!now.frames.right?.f) throw fail(400, "这个人物还没有侧面的站立图，先用 save_character 存一张");
    if ([...given.map(([k]) => k), ...draw].includes("right")) throw fail(400, "right 是骨骼用的站立图：自己的图用 save_character 的 replace，让出图服务画用 draw: [\"right\"]");
    if (!given.length && !draw.length) return { id: a.id, name: a.name, looked: true, missing, ...directionsView(ctx, a), views: count };
    if (draw.length > 8) throw fail(400, "最多 8 个方向");
    const taken = [...given.map(([k]) => k), ...draw].filter(d => now.frames[d]?.f && !now.frames[d].mirrored);
    if (taken.length && b.replace_drawn !== true) throw fail(409, `已经有${taken.map(d => `「${C.DIRECTIONS[d].name}」`).join("")}了，换掉就没有了。先问用户，他同意了再带 replace_drawn: true`, { drawn: taken });
    const ver = a.versions.find(v => v.v === a.current) || a.versions.at(-1), im = decodePng(fs.readFileSync(path.join(now.dir, ver.file))), concept = C.frameFromRegion(im.rgba, im.w, im.h), style = choose(ctx.loadStyles(), b.style, "风格"), settings = { ...now.settings, note: typeof b.note === "string" ? b.note.slice(0, 1000) : now.settings.note };
    const o = { settings, prompts: { ...C.DEFAULT_PROMPTS, ...(now.work.prompts?.version === C.PROMPTS_VERSION ? now.work.prompts : {}) }, style, height: concept.by + 1 }, orders = draw.map(d => ({ d, prompt: D.directionPrompt(d, o) }));
    const fresh = Object.fromEntries(given.map(([d, v]) => { const p = cleaned(ctx, v); return [d, { frame: C.frameFromRegion(p.rgba, p.w, p.h), rawFile: p.meta.from || null, warnings: [] }]; }));
    if (!draw.length) return putDirections(ctx, a, count, fresh);
    const pick = pickService(ctx, b.service, b.model);
    if (b.dry === true) return { dry: true, count: draw.length, service: one(pick.service.name), model: pick.model, prompts: orders };
    const ref = dataUrl(enlarge(D.solidRef(C.placeFrame(concept, C.canvasFor([concept], 4)), settings.bg), 512)), palette = C.paletteOf(concept.rgba);
    return start(async () => {
      // (every view its own request: models follow "front / back / side" much better one at a time)
      const errors = [], got = [];
      await Promise.all(orders.map(async ({ d, prompt }) => {
        try {
          const q = await drawImages(ctx, { prompt, n: 1, size: settings.size === "fit" ? C.sizeForGrid({ cols: 1, rows: 1 }) : settings.size, refImages: [ref], service: pick.service.id, model: pick.model, transparent: settings.bg === "transparent", meta: { subject: `${one(a.name)}：${C.DIRECTIONS[d].name}`, kind: a.kind } }), file = q.images[0]?.file;
          got.push(file);
          const p = await calmly(() => picture(ctx, file)), s = await ask("strip", p.rgba, p.w, p.h, { count: 1, rows: 1, cols: 1, ...D.procOpts(settings, palette, concept.by + 1), matchHeight: false });
          fresh[d] = { frame: s.frames[0], rawFile: file, prompt, warnings: s.warnings || [] };
        } catch (err) { errors.push(`${C.DIRECTIONS[d].name}：${err.message}`); }
      }));
      if (!Object.keys(fresh).length) throw fail(502, `一张都没成：${errors.join("；")}`);
      return { ...await putDirections(ctx, a, count, fresh), paid: draw.length, got: got.filter(Boolean), errors, service: one(pick.service.name), model: pick.model };
    }, b.wait_ms);
  },

  async parts(ctx, b) {
    const a = find(ctx.store, b.who), now = await cutState(ctx, a.id), want = partsOrder(ctx, a.id);
    if (b.replace_edited !== true && (now.own || (now.rig && !now.rig.slice))) throw fail(409, now.own ? "部件是用户自己分过、改过的，换成部件图就没有了。先问他，他同意了再带 replace_edited: true" : "现在的部件也是部件图切的，换掉就没有了。先问用户，他同意了再带 replace_edited: true", { edited: true });
    const use = async raw => {
      await partsAhead(ctx, a.id, raw);
      const dir = path.join(now.dir, "char", "rig"), had = filesIn(dir), info = { id: a.id, name: a.name, what: "rig", text: "换了一套部件（部件图）" };
      let n = null, r = null;
      // (a sheet that doesn't look like him isn't used: then there is nothing to take back either)
      try { ({ n } = await undoable(ctx, had, info, async () => { r = await cutParts(ctx, a.id, raw, { base: b.base }); if (r.rejected) throw fail(422, "rejected"); return { files: filesIn(dir).filter(f => !had.includes(f)) }; })); } catch (err) { if (!r?.rejected) { err.more = { ...(err.more || {}), raw }; throw err; } }
      if (r.rejected) return { id: a.id, name: a.name, rejected: true, picture: raw, warnings: r.report.warnings, rev: revOf(now.dir) };
      noteChange({ by: "mcp", ...info, rev: r.rev, undo: n });
      const ready = await figureOf(ctx, a.id), walk = (await posesAhead(ctx, ready, ["walk"]))[0] || {};
      return { id: a.id, name: a.name, rev: r.rev, undo: n, text: info.text, picture: raw, match: Math.round(100 * (r.report.match || 0)), warnings: r.report.warnings || [], ...(walk.poses ? { walk: (await motionPicture(ctx, a.id, ready, walk)).png } : {}) };
    };
    if (b.picture) { const p = picture(ctx, b.picture); if (p.clean) throw fail(400, "要部件图的原图（r… 开头的）"); return use(p.id); }
    if (b.draw !== true) return { order: want.prompt, size: want.size, ref: want.ref.replace(/^data:image\/png;base64,/, "") };
    const pick = pickService(ctx, b.service, b.model);
    return start(async () => {
      const r = await drawImages(ctx, { prompt: want.prompt, n: 1, size: want.size, refImages: [want.ref], service: pick.service.id, model: pick.model, transparent: true, meta: { subject: `${a.name} 的部件图`, kind: "character", parts_of: a.id } }), im = r.images[0];
      if (!im || im.unreadable) throw fail(502, `部件图${im ? `存下来了（${im.file}），但是打不开` : "没来"}${r.errors.length ? `：${r.errors.join("；")}` : ""}`);
      return { ...await use(im.file), paid: 1, service: one(r.service), model: r.model, sheet: b64(im.png) };
    }, b.wait_ms);
  },

  /** feet that point forward, for a figure whose feet are turned to us. picture: one of a foot from the side; draw: true: by the image service; neither: what it must be like */
  async feet(ctx, b) {
    const a = find(ctx.store, b.who), ready = await figureOf(ctx, a.id), { rig, kind } = ready, dir = ctx.store.assetDir(a.id), stand = (await cutState(ctx, a.id)).stand, had = kind.id === "human" ? F.feetOf(rig) : [];
    if (!had.length) throw fail(400, "这个体型没有脚可以换");
    const own = had.filter(f => f.side?.own), head = { id: a.id, name: a.name }, view = f => ({ foot: f.id, stands: f.state, forward_picture: f.side ? (f.side.own ? "own" : "automatic") : null });
    const use = async raw => {
      const files = filesIn(path.join(dir, "char", "rig")), info = { ...head, what: "rig", text: "换上了朝前的脚" };
      let sides;
      try { sides = F.footSides(rig, raw, C.paletteOf(stand.rgba)); } catch (err) { throw fail(422, `${err.message}（${raw.id}）`); }
      const { n, out } = await undoable(ctx, files, info, async () => ({ rev: await setSides(ctx, a.id, sides, { base: b.base }), files: filesIn(path.join(dir, "char", "rig")).filter(f => !files.includes(f)) }));
      noteChange({ by: "mcp", ...info, rev: out.rev, undo: n });
      const now = await figureOf(ctx, a.id), walk = (await posesAhead(ctx, now, ["walk"]))[0] || {};
      return { ...head, rev: revOf(dir), undo: n, text: info.text, feet: F.feetOf(now.rig).map(view), ...(walk.poses ? { walk: (await motionPicture(ctx, a.id, now, walk)).png } : {}) };
    };
    const o = F.footOrder(rig, stand);
    if (!b.picture && b.draw !== true) return { ...head, rev: revOf(dir), feet: had.map(view), missing: F.missing(rig), order: o.prompt, ref: b64(encodePng(o.refs[0].w, o.refs[0].h, o.refs[0].rgba)) };
    if (own.length && b.replace_edited !== true) throw fail(409, "朝前的脚是用户自己画的或者换过的。先问他，他同意了再带 replace_edited: true", { edited: true });
    if (b.picture) return use(picture(ctx, b.picture));
    const pick = pickService(ctx, b.service, b.model);
    return start(async () => {
      const r = await drawImages(ctx, { prompt: o.prompt, n: 1, size: o.size, refImages: o.refs.map(im => dataUrl(enlarge(D.solidRef(im, "transparent"), 512))), service: pick.service.id, model: pick.model, transparent: true, meta: { subject: `${one(a.name)}：朝前的脚`, kind: "prop" } }), im = r.images[0];
      if (!im) throw fail(502, `没画成：${r.errors.join("；")}`);
      return { ...await use(picture(ctx, im.file)), made: 1, picture: im.file, service: one(r.service), model: r.model, sheet: b64(im.png) };
    }, b.wait_ms);
  },

  async cut(ctx, b) {
    const a = find(ctx.store, b.who), now = await cutState(ctx, a.id), { stand } = now, { w, h } = stand, body = b.body;
    if (body !== undefined && !isKind(body)) throw fail(400, `不认识这种体型。有：${KINDS.map(k => `${k.id}（${k.name}：${k.about}）`).join("、")}`);
    const other = Boolean(now.rig) && body !== undefined && body !== now.kind.id, fresh = !now.labels || other || b.restart === true, kind = body === undefined ? now.kind : KINDS.find(k => k.id === body), own = Object.values(now.rig?.anims || {}).some(x => x?.own);
    if (b.replace_edited !== true) {
      if (fresh && now.own) throw fail(409, "部件是用户自己分过、改过的，重新分就没有了。先问他，他同意了再带 replace_edited: true", { edited: true });
      if (other && own) throw fail(409, "有动作的帧是用户自己改过的，换体型就没有了。先问他，他同意了再带 replace_edited: true", { edited: true });
      if (now.rig && !now.rig.slice) throw fail(409, "现在的骨骼是另外做的部件（AI 部件图），不是从站立图切的，重新切就换掉了。先问用户，他同意了再带 replace_edited: true", { edited: true });
    }
    await kind.ready();
    const z = b.order && typeof b.order === "object" ? b.order : null, parts = now.rig?.parts || [];
    for (const [k, v] of Object.entries(z || {})) if (!kind.parts.some(p => p.id === k) || !Number.isFinite(v)) throw fail(400, `order 要是 { 部件: 数字 }，数字大的在前面。部件：${kind.parts.map(p => p.id).join("、")}`);
    const paint = Array.isArray(b.paint) && b.paint.length, move = b.joints && typeof b.joints === "object" && Object.keys(b.joints).length, send = { body: kind.id, base: b.base };
    if (paint || move || !fresh) {
      const joints = { ...(fresh ? worked("joints", kind.id, stand) : now.joints) };
      for (const [k, v] of Object.entries(move ? b.joints : {})) {
        if (!kind.joints.some(j => j.id === k)) throw fail(400, `没有关节「${k.slice(0, 40)}」。有：${kind.joints.map(j => `${j.id}（${j.name}）`).join("、")}`);
        if (v === null) { joints[k] = null; continue; }
        if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) throw fail(400, `关节 ${k} 要是 [x, y]，尺子上的数`);
        joints[k] = { x: Math.floor(v[0]) + 0.5, y: Math.floor(v[1]) + 0.5 };
      }
      const labels = Uint8Array.from(fresh ? worked("labels", kind.id, stand, joints) : now.labels);
      if (paint && !painted(b.paint, w, h, (p, i) => { const k = kind.parts.findIndex((q, n) => q.id === p.part || q.name === p.part || n + 1 === p.part); if (k < 0) throw fail(400, `没有部件「${String(p.part).slice(0, 40)}」。有：${kind.parts.map((q, n) => `${n + 1} ${q.id}（${q.name}）`).join("、")}`); if (stand.rgba[i * 4 + 3] >= 128) labels[i] = k + 1; })) throw fail(400, `paint 的地方都在图外面（图是 ${w}×${h}）`);
      Object.assign(send, { joints, labels: Buffer.from(labels).toString("base64") });
    }
    await cutAhead(ctx, a.id, send);
    const dir = path.join(now.dir, "char", "rig"), had = filesIn(dir), text = now.rig ? (other ? `把骨骼换成了「${kind.name}」` : fresh ? "重新分了部件" : "改了部件") : `分好了骨骼（${kind.name}）`, info = { id: a.id, name: a.name, what: "rig", text };
    const { n, out } = await undoable(ctx, had, info, async () => { const r = await cutStand(ctx, a.id, send), keep = { ...(fresh ? {} : Object.fromEntries(parts.map(p => [p.id, p.z]))), ...(z || {}) }; if (Object.keys(keep).length) { r.rev = orderParts(ctx, a.id, keep); r.rig = (await cutState(ctx, a.id)).rig; } return { r, files: filesIn(dir).filter(f => !had.includes(f)) }; });
    noteChange({ by: "mcp", ...info, rev: out.r.rev, undo: n });
    const ready = await figureOf(ctx, a.id), walk = (await posesAhead(ctx, ready, ["walk"]))[0] || {}, cutNow = await calmly(() => cutView(out.r)), move2 = walk.poses ? await motionPicture(ctx, a.id, ready, walk) : null, all = listed(ctx, a);
    return { id: a.id, name: a.name, rev: out.r.rev, undo: n, text, body: kind.id, body_name: kind.name, guessed: now.rig || body ? null : { sure: now.guess.sure, why: now.guess.why }, ...cutNow, warnings: out.r.report.warnings || [], problems: out.r.problems.map(u => placeOf(out.r, u)), feet_out: kind.id === "human" ? F.missing(ready.rig) : [], actions: (all?.actions || []).map(x => ({ id: x.id, name: x.name, motion_name: x.motion_name })), ...(move2 ? { walk: move2.png } : {}) };
  }
};

// ─── WebP ──────────────────────────────────────────────────────────────────────

/** one picture in what was sent (a name, or a data URL): a WebP becomes a PNG before anybody looks at it */
async function png(ctx, v) {
  if (typeof v !== "string") return v;
  if (/^r\d{8}_[0-9a-f]{8}\.webp$/.test(v.trim())) return readableRaw(ctx, v.trim());
  const buf = v.startsWith("data:") ? dataUrlToBuffer(v) : null;
  if (!buf || sniffImage(buf)?.ext !== "webp") return v;
  // (can't be converted: kept, so that nothing is lost)
  try { return `data:image/png;base64,${(await readable(buf)).toString("base64")}`; } catch (err) { const file = ctx.store.saveRaw(buf, "webp"); throw fail(err.status || 422, `${err.message}。原图存下来了：${file}`, { picture: file }); }
}
const withPng = run => async (ctx, b, ...more) => {
  const c = { ...b };
  for (const k of ["picture", "png"]) if (c[k] !== undefined) c[k] = await png(ctx, c[k]);
  if (Array.isArray(c.references)) { c.references = c.references.slice(); for (let i = 0; i < c.references.length; i++) c.references[i] = await png(ctx, c.references[i]); }
  if (c.pictures && typeof c.pictures === "object") { c.pictures = { ...c.pictures }; for (const d of Object.keys(c.pictures)) c.pictures[d] = await png(ctx, c.pictures[d]); }
  return run(ctx, c, ...more);
};
export const POST = Object.fromEntries(Object.entries(OWN).map(([k, run]) => [k, withPng(run)]));
