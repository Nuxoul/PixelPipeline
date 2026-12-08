/**
 * New characters (and other pictures) by another AI, from nothing to a skeleton (mcp-routes.mjs looks here, addresses /api/mcp/<name>; the tools: mcp/tools-character.mjs).
 * The same prompts, the same cleaning and the same cutting as on the pages: shared/gen-prompt.js, pixelize.js, the kinds of body.
 *   GET  making                     what can be chosen: kinds, views, styles, palettes, services (names only, never a key), the last pictures
 *   POST generate  { subject, kind?, style?, view?, width?, height?, colors?, outline?, background?, image_size?, references?: [picture | asset | data URL], count?, service?, model?, prompt?, dry? }
 *                  COSTS HIM MONEY. → { images, … }, or { job, running } after 45 s: the service goes on, nothing is lost.  POST generated { job } waits on
 *   POST import    { png: data URL | pixels: { rows, colors }, subject?, kind?, style? } → a picture, cleaned when it is real pixels already
 *   POST cleanup   { picture, … }   → { picture: c…, png }; on a cleaned one: paint, mirror
 *   POST save      { picture, name, kind?, tags?, faces? }   → an asset; a character also gets its standing picture: ready for the skeleton
 *   GET  cut?who=  POST cut { who, body?, paint?: [{ part, box | pixels }], joints?: { id: [x, y] | null }, restart?, replace_edited?, base? } → the skeleton, with a picture
 */
import fs from "node:fs";
import path from "node:path";
import { fail, one, find, characters, undoable, picture as motionPicture, GET as BASIC } from "./mcp-routes.mjs";
import { readPicture, drawImages, keepPicture, keepClean, picture, pickService, dataUrl, shrink, enlarge } from "./pictures.mjs";
import { pixelView } from "./mcp-draw.mjs";
import { dataUrlToBuffer, encodePng, decodePng } from "./png.mjs";
import { cutState, cutStand, figureOf, posesFor, revOf } from "./rig-routes.mjs";
import { noteChange } from "./changes.mjs";
import { isCharacterKind, formFor, genPrompt, cleanupFor } from "../shared/gen-prompt.js";
import { pixelize } from "../shared/pixelize.js";
import { BUILTIN_PALETTES, parseHexList, hexToRgb } from "../shared/palettes.js";
import { KINDS, isKind } from "../shared/bodies.js";
import * as C from "../shared/character.js";

const b64 = buf => buf.toString("base64"), int = (v, lo, hi) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.max(lo, Math.min(hi, Math.round(+v))) : undefined), low = s => String(s ?? "").trim().toLowerCase();
/** by id or name; nothing said = the first one that fits */
function choose(list, v, what, or = null) { if (v === undefined || v === null || v === "") return or; const k = list.find(x => x.id === v) || list.find(x => low(x.name) === low(v)) || list.find(x => low(x.name).includes(low(v))); if (!k) throw fail(404, `没有${what}「${String(v).slice(0, 40)}」。有：${list.slice(0, 40).map(x => `${x.id}（${one(x.name)}）`).join("、") || "一个都没有"}`); return k; }
const kindsOf = p => [...p.kinds.filter(k => k.mine), ...p.kinds.filter(k => !k.mine)];

// ─── a new picture ─────────────────────────────────────────────────────────────

/** what is asked for → { kind, form, style, prompt, size } */
function order(ctx, b) {
  const p = ctx.loadPresets(), kind = choose(kindsOf(p), b.kind, "素材类型", p.kinds.find(k => k.id === "character")), style = choose(ctx.loadStyles(), b.style, "风格"), person = isCharacterKind(p, kind.id);
  const view = choose(p.views, b.view, "视角")?.id, bg = choose(p.backgrounds, b.background, "背景")?.id;
  // (a skeleton needs a side view: for a character that is the rule here, whatever its kind says)
  const form = formFor(p, kind, { w: int(b.width, 4, 512), h: int(b.height, 4, 512), view: view ?? (person ? "side" : undefined), outline: typeof b.outline === "boolean" ? b.outline : style ? style.outline !== false : undefined, colors: int(b.colors, 2, 64) ?? (style?.colors || undefined), bg });
  const size = b.image_size === undefined ? "1024x1024" : p.imageSizes.includes(b.image_size) ? b.image_size : (() => { throw fail(400, `image_size 要是 ${p.imageSizes.map(s => s || '""').join("、")} 里的一个`); })();
  const prompt = typeof b.prompt === "string" && b.prompt.trim() ? b.prompt.trim().slice(0, 12000) : genPrompt(p, kind, form, { subject: String(b.subject || "").slice(0, 4000), style });
  return { presets: p, kind, form, style, person, size, prompt };
}
const metaOf = (o, b) => ({ kind: o.kind.id, subject: String(b.subject || "").slice(0, 2000), ...o.form, fill: Boolean(o.kind.fill || o.kind.id === "tile"), style: o.style ? { name: o.style.name, palette: o.style.palette } : null });

function reference(ctx, v) {
  const s = String(v || "");
  if (s.startsWith("data:")) { const im = readPicture(dataUrlToBuffer(s) || Buffer.alloc(0)); return dataUrl(Math.max(im.w, im.h) <= 256 ? enlarge(im, 768) : shrink(im, 1024)); }
  if (/^[rc]\d{8}_/.test(s)) { const p = picture(ctx, s); return dataUrl(p.clean ? enlarge(p, 768) : shrink(p, 1024)); }
  const all = ctx.store.listAssets(""), a = all.find(x => x.id === s) || all.find(x => low(one(x.name)) === low(s));
  if (!a) throw fail(404, `没有参考图「${one(s).slice(0, 40)}」：要一张图的名字（r… 或 c…），或者素材库里一个素材的名字`);
  const ver = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
  return dataUrl(enlarge(decodePng(fs.readFileSync(path.join(ctx.store.assetDir(a.id), ver.file))), 768));
}
const styleRefs = (ctx, st) => (st?.refs || []).flatMap(f => { try { return [dataUrl(shrink(readPicture(fs.readFileSync(path.join(ctx.styleRefDir(st.scope), f))), 1024))]; } catch { return []; } });

const jobs = new Map(), WAIT_MS = 45000;
let jobN = 0;
/** → its result, or that it still runs */
async function waitFor(id, wait = WAIT_MS) {
  const j = jobs.get(id);
  if (!j) throw fail(404, `没有「${String(id).slice(0, 20)}」这次出图。出好的图在 making 的 pictures 里`);
  let timer;
  await Promise.race([j.end, new Promise(ok => { timer = setTimeout(ok, Math.min(WAIT_MS, wait)); })]);
  clearTimeout(timer);
  if (!j.over) return { job: id, running: true, seconds: Math.round((Date.now() - j.at) / 1000) };
  if (j.error) throw j.error;
  return j.result;
}

function tidyJobs() { for (const [k, j] of jobs) if (j.over && Date.now() - j.at > 3600e3) jobs.delete(k); }

// ─── cleaning ──────────────────────────────────────────────────────────────────

const REAL = 160;   // a picture up to this size is real pixels already

/** how a picture is cleaned when nobody says anything: like the panel opens on the page. Real pixels stay exactly as they are */
function defaults(im) {
  const m = im.meta || {}, real = Math.max(im.w, im.h) <= REAL, pal = m.style?.palette;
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
  const src = picture(ctx, b.picture), known = ["picture", "pixel_size", "height", "colors", "merge", "palette", "background", "background_tolerance", "remove_single_pixels", "outline", "trim", "canvas", "align", "mirror", "paint"], odd = Object.keys(b).find(k => !known.includes(k));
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
    const r = pixelize(from.rgba, from.w, from.h, p);
    ({ grid, info } = r); im = r; params = p;
    if (!r.w || !r.palette.length) throw fail(422, "整理完什么都不剩了：背景容差太大，或者原图是空的。background_tolerance 调小，或者 background: \"keep\"");
    if (grid.found === false && p.pixelSize === "auto") notes.push(`没找到明显的像素格子，先按横向 ${p.fallbackWidth} 格切的。用 height 说人物要多少像素高，或者用 pixel_size 说原图里一个像素多宽`);
    if (r.w > 256 || r.h > 256) notes.push("结果很大，可能像素大小找错了：用 height 或 pixel_size 说清楚");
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
  const palette = pal.map(c => (Array.isArray(c) ? c.map(v => v.toString(16).padStart(2, "0")).join("") : String(c).replace("#", ""))), { at: _, ...rest } = meta, id = keepClean(ctx, im, { ...rest, palette });
  const v = pixelView(im);
  return { picture: id, w: im.w, h: im.h, content: { w: f.w, h: f.h }, colors: palette.length, palette: palette.slice(0, 32), notes, ...(grid ? { pixel_size: grid.pitchX ? Math.round(100 * grid.pitchX) / 100 : null, background: info?.backgroundColor || null } : {}), png: b64(v.png) };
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
    png: b64(pixelView(stand, { panels: [{ rgba }], marks, texts }).png), size: [w, h],
    parts: kind.parts.map((p, i) => { const px = sum.get(i + 1); return px ? { n: i + 1, id: p.id, name: p.name, pixels: px.length, box: [Math.min(...px.map(k => k % w)), P(px[0] / w), Math.max(...px.map(k => k % w)), P(px.at(-1) / w)] } : null; }).filter(Boolean),
    missing: kind.parts.filter((_, i) => !sum.has(i + 1)).map(p => ({ id: p.id, name: p.name })),
    joints: Object.fromEntries(kind.joints.filter(j => joints[j.id]).map(j => [j.id, [P(joints[j.id].x), P(joints[j.id].y)]]))
  };
}
const placeOf = (s, u) => { const { w } = s.stand, xs = u.px.map(i => i % w), ys = u.px.map(i => Math.floor(i / w)); return { text: u.text, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; };

const filesIn = dir => { try { return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath ?? e.path, e.name)); } catch { return []; } };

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
      pictures: fs.readdirSync(raw).filter(f => /^r\d{8}_[0-9a-f]{8}\.(png|jpg)$/.test(f)).map(f => [f, fs.statSync(path.join(raw, f)).mtimeMs]).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([f, t]) => { let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(ctx.DATA_DIR, "mcp", "pictures", `${f}.json`), "utf8")); } catch { /* from the page */ } return { picture: f, at: new Date(t).toISOString(), subject: one(m.subject || "") }; })
    };
  },
  async cut(ctx, q) {
    const a = find(ctx.store, q.get("who")), s = await cutState(ctx, a.id), rev = revOf(ctx.store.assetDir(a.id));
    if (!s.labels) return { id: a.id, name: a.name, rev, body: s.kind.id, body_name: s.kind.name, none: true, size: [s.stand.w, s.stand.h], png: b64(pixelView(s.stand).png) };
    return { id: a.id, name: a.name, rev, body: s.kind.id, body_name: s.kind.name, by_hand: Boolean(s.own), ...cutView(s), problems: s.kind.checkCut(s.stand, s.labels, s.joints).map(u => placeOf(s, u)) };
  }
};

export const POST = {
  async generate(ctx, b) {
    if (!String(b.subject || "").trim() && !String(b.prompt || "").trim()) throw fail(400, "要说画什么（subject）");
    const o = order(ctx, b), n = b.count === undefined ? 1 : b.count, refs = Array.isArray(b.references) ? b.references : [];
    if (!Number.isInteger(n) || n < 1 || n > 4) throw fail(400, "count 要是 1 到 4：一次最多 4 张，每张都花用户的钱");
    if (refs.length > 4) throw fail(400, "references 最多 4 张");
    const pick = pickService(ctx, b.service, b.model), given = refs.map(r => reference(ctx, r)), meta = { ...metaOf(o, b), source: { style: o.style?.name || "" } };
    if (b.dry === true) return { prompt: o.prompt, service: one(pick.service.name), model: pick.model, count: n, size: o.size, references: given.length + styleRefs(ctx, o.style).length };
    tidyJobs();
    const id = `g${++jobN}`, j = { at: Date.now(), over: false };
    // (not tied to the connection: what is paid for arrives and is kept, also when the other side has hung up)
    j.end = drawImages(ctx, { prompt: o.prompt, n, size: o.size, refImages: [...styleRefs(ctx, o.style), ...given], service: pick.service.id, model: pick.model, transparent: o.form.bg === "transparent", meta }).then(r => {
      const images = r.images.map(im => ({ picture: im.file, w: im.w, h: im.h, ...(im.unreadable ? { unreadable: true } : { png: b64(im.png) }) }));
      j.result = { images, character: o.person, service: one(r.service), model: r.model, asked: r.asked, got: r.got, errors: r.errors.map(e => String(e).slice(0, 300)), note: r.note, prompt: o.prompt, seconds: Math.round((Date.now() - j.at) / 1000) };
      // one picture: what it becomes when nothing is said
      if (images.length === 1 && images[0].png) try { j.result.cleaned = clean(ctx, { picture: images[0].picture }); } catch (err) { j.result.cleaned_error = err.message; }
    }).catch(err => { j.error = err.status && err.more ? err : fail(502, `出图没成：${err.message}`); }).finally(() => { j.over = true; });
    jobs.set(id, j);
    return waitFor(id, Number(b.wait_ms) > 0 ? Number(b.wait_ms) : WAIT_MS);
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
    const name = one(b.name), p = ctx.loadPresets();
    if (!name) throw fail(400, "要给它起个名字（name）");
    let src = picture(ctx, b.picture);
    if (!src.clean) { const c = clean(ctx, { picture: src.id }); src = picture(ctx, c.picture); }
    const m = src.meta, kind = choose(kindsOf(p), b.kind ?? m.kind, "素材类型", p.kinds.find(k => k.id === "character")), person = isCharacterKind(p, kind.id), { store } = ctx;
    if (b.faces !== undefined && !["left", "right"].includes(b.faces)) throw fail(400, "faces 要是 right 或 left：这张图脸朝哪边");
    let { rgba, w, h } = src;
    if (person && b.faces === "left") rgba = C.mirrorFrame({ rgba, w, h, ax: 0, by: 0 }).rgba;
    const twins = store.listAssets("").filter(a => low(one(a.name)) === low(name)).length, info = { id: null, name, what: "asset", text: `存了${person ? "新人物" : "新素材"}「${name}」` };
    const { n, out } = await undoable(ctx, [], info, () => {
      const a = store.createAsset({ name, tags: Array.isArray(b.tags) ? b.tags : [], kind: kind.id, pivot: person ? "bottom" : m.pivot || kind.pivot, prompt: m.subject || "", finalPrompt: m.finalPrompt || "", source: m.source || null, params: m.params ? { ...m.params, edited: Boolean(m.edited) } : null, palette: m.palette || [] }, encodePng(w, h, rgba), m.from || null, { w, h });
      const dir = store.assetDir(a.id);
      if (person) {
        // what the character page does with one direction: the picture is the direction
        const f = C.frameFromRegion(rgba, w, h), cv = C.canvasFor([f]), s = C.placeFrame(f, cv);
        fs.mkdirSync(path.join(dir, "char"), { recursive: true });
        fs.writeFileSync(path.join(dir, "char", "dir_right.png"), encodePng(s.w, s.h, s.rgba));
        fs.writeFileSync(path.join(dir, "char", "work.json"), JSON.stringify({ settings: { v: 3, directions: 1 }, actions: [], prompts: {}, directions: { right: { rawFile: m.from || null, mirrored: false, warnings: [], status: "done", error: "", cx: cv.cx, base: cv.base, file: "char/dir_right.png" } }, cells: {}, updatedAt: new Date().toISOString() }, null, 2));
      }
      return { id: a.id, files: filesIn(dir), info: { id: a.id } };
    });
    noteChange({ by: "mcp", ...info, id: out.id, undo: n });
    return { id: out.id, name, kind: kind.id, character: person, w, h, undo: n, twins, text: info.text, png: b64(pixelView({ rgba, w, h }).png) };
  },

  async cut(ctx, b) {
    const a = find(ctx.store, b.who), now = await cutState(ctx, a.id), { stand } = now, { w, h } = stand, body = b.body;
    if (body !== undefined && !isKind(body)) throw fail(400, `不认识这种体型。有：${KINDS.map(k => `${k.id}（${k.name}：${k.about}）`).join("、")}`);
    const other = Boolean(now.rig) && body !== undefined && body !== now.kind.id, fresh = !now.labels || other || b.restart === true, kind = body === undefined ? now.kind : KINDS.find(k => k.id === body), own = Object.values(now.rig?.anims || {}).some(x => x?.own);
    if (b.replace_edited !== true) {
      if (fresh && now.own) throw fail(409, "部件是用户自己分过、改过的，重新分就没有了。先问他，他同意了再带 replace_edited: true", { edited: true });
      if (other && own) throw fail(409, "有动作的帧是用户自己改过的，换体型就没有了。先问他，他同意了再带 replace_edited: true", { edited: true });
      if (now.rig && !now.rig.slice) throw fail(409, "现在的骨骼是另外做的部件（AI 部件图，花过钱），不是从站立图切的，重新切就换掉了。先问用户，他同意了再带 replace_edited: true", { edited: true });
    }
    await kind.ready();
    const paint = Array.isArray(b.paint) && b.paint.length, move = b.joints && typeof b.joints === "object" && Object.keys(b.joints).length, send = { body: kind.id, base: b.base };
    if (paint || move || !fresh) {
      const joints = { ...(fresh ? kind.guessJoints(stand) : now.joints) };
      for (const [k, v] of Object.entries(move ? b.joints : {})) {
        if (!kind.joints.some(j => j.id === k)) throw fail(400, `没有关节「${k.slice(0, 40)}」。有：${kind.joints.map(j => `${j.id}（${j.name}）`).join("、")}`);
        if (v === null) { joints[k] = null; continue; }
        if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) throw fail(400, `关节 ${k} 要是 [x, y]，尺子上的数`);
        joints[k] = { x: Math.floor(v[0]) + 0.5, y: Math.floor(v[1]) + 0.5 };
      }
      const labels = Uint8Array.from(fresh ? kind.guessLabels(stand, joints) : now.labels);
      if (paint && !painted(b.paint, w, h, (p, i) => { const k = kind.parts.findIndex((q, n) => q.id === p.part || q.name === p.part || n + 1 === p.part); if (k < 0) throw fail(400, `没有部件「${String(p.part).slice(0, 40)}」。有：${kind.parts.map((q, n) => `${n + 1} ${q.id}（${q.name}）`).join("、")}`); if (stand.rgba[i * 4 + 3] >= 128) labels[i] = k + 1; })) throw fail(400, `paint 的地方都在图外面（图是 ${w}×${h}）`);
      Object.assign(send, { joints, labels: Buffer.from(labels).toString("base64") });
    }
    const dir = path.join(now.dir, "char", "rig"), had = filesIn(dir), text = now.rig ? (other ? `把骨骼换成了「${kind.name}」` : fresh ? "重新分了部件" : "改了部件") : `分好了骨骼（${kind.name}）`, info = { id: a.id, name: a.name, what: "rig", text };
    const { n, out } = await undoable(ctx, had, info, async () => { const r = await cutStand(ctx, a.id, send); return { r, files: filesIn(dir).filter(f => !had.includes(f)) }; });
    noteChange({ by: "mcp", ...info, rev: out.r.rev, undo: n });
    const ready = await figureOf(ctx, a.id), walk = posesFor(ctx, ready, "walk"), move2 = walk.poses ? await motionPicture(ctx, a.id, ready, walk) : null, all = BASIC.characters(ctx).items.find(c => c.id === a.id);
    return { id: a.id, name: a.name, rev: out.r.rev, undo: n, text, body: kind.id, body_name: kind.name, guessed: now.rig || body ? null : { sure: now.guess.sure, why: now.guess.why }, ...cutView(out.r), warnings: out.r.report.warnings || [], problems: out.r.problems.map(u => placeOf(out.r, u)), actions: (all?.actions || []).map(x => ({ id: x.id, name: x.name, motion_name: x.motion_name })), ...(move2 ? { walk: move2.png } : {}) };
  }
};
