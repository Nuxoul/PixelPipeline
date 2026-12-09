/**
 * Effects for another AI (MCP, PixelPipeline addition): the short form it reads and writes, and the words that explain it. A .vfx.json is a desk full of nodes and
 * wires; here an effect is a list of layers with their colours and extras, and this turns one into the other. Data only: nothing of it is ever run as code.
 * Contract: docs/MCP-接口约定.md. Used by sdk/export/pp-effects.mjs. No node: imports.
 *   formOf(file)                        .vfx.json → the short form
 *   fileOf(form, registry, { original, sizes }) the short form → { file, problems: [English] }; file null = no use. original: his file that is being changed: his
 *                                       nodes keep their places, what he switched off or never connected stays
 *   effectGuide(registry, examples, sizes) how to write one
 * sizes: body id → { after, w, h }: so many frames after its start it is strongest, so big it is then (pp-effects.mjs measures it)
 * In the form frames count from 1, like everywhere an AI sees them; in the file from 0.
 */
import { ELEMENT_IDS } from "../sdk/core/categories.js";
import { PROJECTILE_DEFAULTS } from "../sdk/core/projectile.js";
import { BEAM_DEFAULTS } from "../sdk/core/beam.js";
import { EMITTER_DEFAULTS } from "../sdk/core/emitter.js";
import { normalizeTransform } from "../sdk/core/transform.js";

const isNum = v => typeof v === "number" && Number.isFinite(v), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r2 = v => Math.round(v * 100) / 100, text = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]+/g, " ").trim().slice(0, n) : "");
export const SHAPES = ["ribbon", "projectile", "beam", "emitter", "body", "custom_shape"];
const CATEGORIES = ["attack", "projectile", "impact", "aoe", "cast", "status", "movement", "other"], ANCHORS = ["weapon", "body", "caster", "caster_to_target", "target", "ground"], MODES = ["oneshot", "loop", "travel"];

// ─── what a layer's data may be ────────────────────────────────────────────────

const N = (lo, hi, whole = false) => ({ is: "number", lo, hi, whole }), OF = (...list) => ({ is: "one", list }), P = { is: "point" }, B = { is: "bool" }, path4 = { is: "points", n: [4, 4] };
/** fields that are frame numbers: from 1 in the form, from 0 in the file */
const FRAMES = ["frameStart", "frameEnd", "peakFrame"], moved = (o, by) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, FRAMES.includes(k) && isNum(v) ? v + by : v]));
const CURVE = { points: { is: "points", n: [2, 60] }, mode: OF("bezier", "freehand", "ellipse"), frameStart: N(1, 91, true), frameEnd: N(2, 96, true), peakFrame: N(1, 96, true), widthPeak: N(1, 40), brushId: { is: "asset", type: "texture" } };
const FIELDS = {
  ribbon: { frameStart: N(1, 91, true), frameEnd: N(2, 96, true), peakFrame: N(1, 96, true), center: path4, inner: path4, width: { is: "width" }, bias: N(-1, 1), flip: B, behind: { is: "behind" } },
  projectile: { shape: OF("orb", "arrow", "bolt", "shard"), path: OF("linear", "arc", "wave"), easing: OF("linear", "accel", "easeOut", "easeInOut"), start: P, end: P, arcHeight: N(-60, 60), waveAmp: N(0, 40), waveCycles: N(0, 8), frameStart: N(1, 91, true), frameEnd: N(2, 96, true), headRadius: N(1, 24), trailLen: N(0, 1) },
  beam: { start: P, end: P, width: N(2, 40), frameStart: N(1, 91, true), chargeFrames: N(0, 40, true), holdFrames: N(1, 60, true), fadeFrames: N(1, 40, true), jagged: N(0, 1), pulseFreq: N(0, 8), endFlare: B },
  emitter: { pattern: OF("shield", "orbit", "rise", "frost", "heal"), count: N(1, 40, true), radius: N(4, 56), squash: N(0.1, 1.5), cycles: N(1, 6, true), size: N(1, 8), center: P },
  body: { peakFrame: N(1, 96, true), frameStart: N(1, 91, true), offsetX: N(-64, 64), offsetY: N(-64, 64), scale: N(0.25, 3) },
  custom_shape: { curves: { is: "curves" } }
};

/** one value against its rule; undefined = no use (said) */
function take(rule, v, where, say, registry) {
  const point = p => (Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]) ? [r2(clamp(p[0], -64, 192)), r2(clamp(p[1], -64, 192))] : null);
  if (rule.is === "number") { if (!isNum(v)) return void say(`${where} must be a number`); const q = clamp(rule.whole ? Math.round(v) : r2(v), rule.lo, rule.hi); if (q !== v && Math.abs(q - v) > 0.51) say(`${where} = ${v} is out of range, ${rule.lo} to ${rule.hi}: ${q} is used`); return q; }
  if (rule.is === "one") return rule.list.includes(v) ? v : void say(`${where} must be one of: ${rule.list.join(", ")}`);
  if (rule.is === "bool") return typeof v === "boolean" ? v : void say(`${where} must be true or false`);
  if (rule.is === "point") return point(v) || void say(`${where} must be [x, y]`);
  if (rule.is === "points") { const l = Array.isArray(v) ? v.map(point) : []; return l.length >= rule.n[0] && l.length <= rule.n[1] && l.every(Boolean) ? l : void say(`${where} must be ${rule.n[0] === rule.n[1] ? rule.n[0] : `${rule.n[0]} to ${rule.n[1]}`} points [x, y]`); }
  if (rule.is === "width") { if (isNum(v)) return { start: 0.08, peak: clamp(v, 1, 40), end: 0.12, peakAt: 0.56 }; if (!v || typeof v !== "object") return void say(`${where} must be a number or { start, peak, end, peakAt }`); const n = (k, d, lo, hi) => (isNum(v[k]) ? r2(clamp(v[k], lo, hi)) : d); return { start: n("start", 0.08, 0, 1), peak: n("peak", 14, 1, 40), end: n("end", 0.12, 0, 1), peakAt: n("peakAt", 0.56, 0, 1) }; }
  if (rule.is === "behind") return v === null || v === false ? null : isNum(v) ? clamp(r2(v), 0, 1) : void say(`${where} must be 0 to 1, or null`);
  if (rule.is === "asset") return registry.get(rule.type, v) ? v : void say(`${where}: there is no ${rule.type} "${text(v, 40)}"`);
  if (rule.is === "curves") { if (!Array.isArray(v) || !v.length) return void say(`${where} must be a list of strokes`); return v.slice(0, 10).map((c, i) => { const o = {}; for (const [k, q] of Object.entries(CURVE)) if (c?.[k] !== undefined) { const x = take(q, c[k], `${where}[${i}].${k}`, say, registry); if (x !== undefined) o[k] = x; } return o.points ? { mode: o.points.length === 4 ? "bezier" : "freehand", frameStart: 1, frameEnd: 11, peakFrame: 5, widthPeak: 10, ...o } : null; }).filter(Boolean); }
  return undefined;
}

// ─── file → form ───────────────────────────────────────────────────────────────

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** a body that was placed in the page has a transform, and then that counts and not offsetX / offsetY / scale: the same three numbers out of it, and back into it (turned and mirrored stays) */
const placeOf = d => { const t = normalizeTransform(d.transform, d); return { offsetX: r2(t.x), offsetY: r2(t.y), scale: r2((Math.abs(t.scaleX) + Math.abs(t.scaleY)) / 2) }; };
function place(data, was, d) {
  const p = placeOf(was), t = normalizeTransform(was.transform, was), by = isNum(d.scale) && d.scale !== p.scale ? d.scale / p.scale : 1, moved = { ...(isNum(d.offsetX) && d.offsetX !== p.offsetX ? { x: d.offsetX } : {}), ...(isNum(d.offsetY) && d.offsetY !== p.offsetY ? { y: d.offsetY } : {}), ...(by !== 1 ? { scaleX: r2(t.scaleX * by), scaleY: r2(t.scaleY * by) } : {}) };
  for (const k of ["offsetX", "offsetY", "scale"]) if (was[k] === undefined) delete data[k]; else data[k] = was[k];
  data.transform = { ...was.transform, ...moved };
}

export function formOf(file) {
  const g = file.graph || { nodes: [], wires: [] }, by = new Map(g.nodes.map(n => [n.id, n])), into = (id, port) => g.wires.filter(w => w.to === id && w.port === port).map(w => by.get(w.from)).filter(n => n && !n.bypass);
  const id = n => n?.data?.assetId, palette = n => id(into(n.id, "palette")[0]) || null, element = n => { const e = into(n.id, "element")[0]; return e ? (palette(e) ? { id: id(e), palette: palette(e) } : id(e)) : null; };
  const layers = g.nodes.filter(n => !n.bypass && (SHAPES.includes(n.type) || n.type === "curve")).map(n => {
    const type = n.type === "curve" ? "ribbon" : n.type, d = n.data || {}, data = {};
    for (const k of Object.keys(FIELDS[type])) if (d[k] !== undefined) data[k] = d[k];
    if (type === "ribbon") { const q = d.geometry || {}; for (const k of ["center", "width", "bias", "flip"]) if (q[k] !== undefined) data[k] = q[k]; if (q.mode === "dual" && q.inner) data.inner = q.inner; data.behind = d.zSplit?.enabled ? d.zSplit.at : null; }
    if (type === "custom_shape") data.curves = (d.curves || []).map(c => Object.fromEntries(Object.keys(CURVE).filter(k => c[k] !== undefined).map(k => [k, c[k]])));
    const tex = id(into(n.id, "texture")[0]) || (type === "ribbon" ? d.brushId : null), traits = into(n.id, "trait").map(t => { const e = element(t), p = t.data?.params; return e || (p && Object.keys(p).length) ? { id: id(t), ...(p && Object.keys(p).length ? { params: p } : {}), ...(e ? { element: e } : {}) } : id(t); });
    if (type === "custom_shape") data.curves = data.curves.map(c => moved(c, 1));
    Object.assign(data, moved(data, 1));
    if (type === "body" && d.transform) Object.assign(data, placeOf(d));
    return { id: n.id, type, ...(type === "body" ? { body: id(n) } : {}), ...(palette(n) ? { palette: palette(n) } : {}), ...(tex ? { texture: tex } : {}), ...(element(n) ? { element: element(n) } : {}), ...(traits.length ? { traits } : {}), data };
  });
  return { name: file.name, category: file.category || "other", subtype: file.subtype || "", elements: file.elements || [], mode: file.playback?.mode || "oneshot", frames: file.playback?.frames, fps: file.playback?.fps, anchor: file.anchor?.type || "weapon", hit: isNum(file.stage?.triggerFrame) ? file.stage.triggerFrame + 1 : null, layers };
}

// ─── form → file ───────────────────────────────────────────────────────────────

export function fileOf(form, registry, { original = null, sizes = null } = {}) {
  const problems = [], say = t => { if (problems.length < 15 && !problems.includes(t)) problems.push(t); };
  if (!form || typeof form !== "object" || Array.isArray(form)) return { file: null, problems: ["The effect must be an object, see effect_guide"] };
  if (!Array.isArray(form.layers) || !form.layers.length) return { file: null, problems: ['"layers" is missing: an effect is a list of layers, see effect_guide'] };
  const names = t => registry.list(t).map(a => a.id), asset = (type, v, where) => { if (v === undefined || v === null || v === "") return null; if (typeof v === "string" && registry.get(type, v)) return v; say(`${where}: there is no ${type} "${text(String(v), 40)}". There are: ${names(type).join(", ")}`); return null; };
  const one = (list, v, d, where) => { if (v === undefined || v === null) return d; if (list.includes(v)) return v; say(`${where} must be one of: ${list.join(", ")}`); return d; }, int = (v, lo, hi, d, where) => (v === undefined || v === null ? d : isNum(v) ? clamp(Math.round(v), lo, hi) : (say(`${where} must be a whole number`), d));
  const was = original?.graph || { nodes: [], wires: [] }, old = new Map(was.nodes.map(n => [n.id, n])), shown = new Set(original ? formOf(original).layers.map(l => l.id) : []), nodes = [], wires = [], used = new Set(), ids = new Set(was.nodes.map(n => n.id));
  let k = 0;
  const fresh = p => { let id; do id = `${p}_${++k}`; while (ids.has(id)); ids.add(id); return id; };
  const wire = (from, to, port) => { wires.push({ id: `w_${wires.length + 1}`, from, to, port }); };
  /** a node for an asset, one for all layers that use it the same way; of his the one that is the same */
  const made = new Map();
  const input = (type, assetId, params, subs, x) => {
    const key = JSON.stringify([type, assetId, params || null, subs]);
    if (made.has(key)) return made.get(key);
    const mine = was.nodes.find(n => n.type === type && !n.bypass && !used.has(n.id) && n.data?.assetId === assetId && same(n.data?.params || {}, params || {})), id = mine ? mine.id : fresh(`n_${type}`);
    nodes.push(mine ? structuredClone(mine) : { id, type, x, y: 60 + 120 * nodes.length % 720, bypass: false, data: { assetId, ...(type === "trait" ? { params: params || {} } : {}) } });
    used.add(id); made.set(key, id);
    for (const [port, from] of subs) wire(from, id, port);
    return id;
  };
  const elementOf = (v, where) => { if (v === undefined || v === null) return null; const id = asset("element", typeof v === "object" ? v.id : v, where); if (!id) return null; const pal = typeof v === "object" ? asset("palette", v.palette, `${where}.palette`) : null; return input("element", id, null, pal ? [["palette", input("palette", pal, null, [], 60)]] : [], 200); };
  form.layers.slice(0, 12).forEach((l, i) => {
    const where = `layers[${i}]`;
    if (!l || typeof l !== "object") return say(`${where} must be an object`);
    if (!SHAPES.includes(l.type)) return say(`${where}.type must be one of: ${SHAPES.join(", ")}`);
    const mine = l.id !== undefined ? old.get(l.id) : null, type = l.type, src = l.data && typeof l.data === "object" ? l.data : {}, d = {};
    for (const [f, v] of Object.entries(src)) { const rule = Object.hasOwn(FIELDS[type], f) ? FIELDS[type][f] : null; if (!rule) { if (f !== "name" && f !== "seed") say(`${where}.data.${text(f, 30)} isn't known for a ${type}. Known: ${Object.keys(FIELDS[type]).join(", ")}`); continue; } const q = take(rule, v, `${where}.data.${f}`, say, registry); if (q !== undefined) d[f] = q; }
    Object.assign(d, moved(d, -1));
    if (d.curves) d.curves = d.curves.map(c => moved(c, -1));
    if (type === "ribbon" && !d.center) return say(`${where}.data.center is missing: the 4 points of the stroke's path`);
    if (type === "custom_shape" && !d.curves?.length) return say(`${where}.data.curves is missing`);
    const body = type === "body" ? asset("body", l.body, `${where}.body`) : null;
    if (type === "body" && !body) return l.body ? undefined : say(`${where}.body is missing. There are: ${names("body").join(", ")}`);
    // when it is to be seen at its strongest: it has to begin so much earlier
    if (type === "body" && isNum(d.peakFrame)) { const want = d.peakFrame - (sizes?.get(body)?.after ?? 0); if (want < 0) say(`${where}: ${body} needs ${-want} frames more before it is strongest, it is so at frame ${d.peakFrame - want + 1}. Let the hit and the other layers be later, or take another body`); d.frameStart = Math.max(0, want); }
    delete (type === "body" ? d : {}).peakFrame;
    if (isNum(d.frameEnd) && isNum(d.frameStart) && d.frameEnd <= d.frameStart) { say(`${where}: frameEnd must be after frameStart`); d.frameEnd = d.frameStart + 4; }
    const base = mine && (mine.type === type || (mine.type === "curve" && type === "ribbon")) ? structuredClone(mine) : { id: fresh("n_layer"), type, x: 380, y: 60 + 200 * i, bypass: false, data: { name: text(l.name, 30) || type, seed: 101 + 17 * i } };
    if (type === "ribbon") {
      const { center, inner, width, bias, flip, behind, ...rest } = d, g = base.data.geometry || {};
      Object.assign(base.data, { frameStart: 0, frameEnd: 9, peakFrame: Math.round(((rest.frameStart ?? 0) + (rest.frameEnd ?? 9)) * 0.35), ...(mine ? { frameStart: base.data.frameStart, frameEnd: base.data.frameEnd, peakFrame: base.data.peakFrame } : {}), ...rest, geometry: { ...g, mode: inner ? "dual" : "center", center, inner: inner || g.inner || center, width: width || g.width || { start: 0.08, peak: 12, end: 0.12, peakAt: 0.56 }, bias: bias ?? g.bias ?? 0.25, flip: flip ?? g.flip ?? true }, ...(behind !== undefined ? { zSplit: { enabled: behind !== null, at: behind ?? 0.42, backFirst: true } } : base.data.zSplit ? {} : { zSplit: { enabled: false, at: 0.42, backFirst: true } }) });
    } else if (type === "body") Object.assign(base.data, { assetId: body, frameStart: 0, offsetX: 0, offsetY: 0, scale: 1, ...(mine ? base.data : {}), ...d, assetId: body });
    if (type === "body" && mine?.data?.transform && mine.type === "body") place(base.data, mine.data, d);
    else if (type === "custom_shape") { const had = base.data.curves || [], cut = c => Object.fromEntries(Object.keys(CURVE).filter(q => c?.[q] !== undefined).map(q => [q, c[q]])); base.data.curves = d.curves.map(c => structuredClone(had.find(h => same(cut(h), cut(c)))) || { ...c }); }   // (a stroke nobody changed keeps his colour and notes)
    else Object.assign(base.data, mine ? {} : type === "projectile" ? { ...PROJECTILE_DEFAULTS, ...base.data } : type === "beam" ? { ...BEAM_DEFAULTS, ...base.data } : type === "emitter" ? { ...EMITTER_DEFAULTS, ...base.data } : {}, d);
    used.add(base.id);
    const tex = ["ribbon", "projectile", "beam"].includes(type) ? asset("texture", l.texture, `${where}.texture`) : (l.texture ? say(`${where}: a ${type} has no texture`) : null), pal = asset("palette", l.palette, `${where}.palette`), el = elementOf(l.element, `${where}.element`);
    if (tex) wire(input("texture", tex, null, [], 60), base.id, "texture");
    if (pal) wire(input("palette", pal, null, [], 60), base.id, "palette");
    if (el) wire(el, base.id, "element");
    for (const [j, t] of (Array.isArray(l.traits) ? l.traits : []).slice(0, 5).entries()) {
      const id = asset("trait", typeof t === "object" && t ? t.id : t, `${where}.traits[${j}]`), spec = id && registry.get("trait", id).params, params = {};
      if (!id) continue;
      for (const [f, v] of Object.entries((typeof t === "object" && t?.params) || {})) { const q = spec && Object.hasOwn(spec, f) ? spec[f] : null; if (!q || !isNum(v)) { say(`${where}.traits[${j}].params.${text(f, 20)} isn't known for ${id}. Known: ${Object.keys(spec || {}).join(", ") || "none"}`); continue; } params[f] = r2(clamp(v, q.min, q.max)); }
      const te = typeof t === "object" ? elementOf(t?.element, `${where}.traits[${j}].element`) : null;
      wire(input("trait", id, params, te ? [["element", te]] : [], 200), base.id, "trait");
    }
    nodes.push(base);
  });
  if (!nodes.some(n => SHAPES.includes(n.type) || n.type === "curve")) return { file: null, problems: problems.length ? problems : ["No layer can be used"] };
  // of his: what wasn't part of the picture stays on his desk
  const stays = n => n && !n.bypass && !shown.has(n.id) && n.type === "composite", wired = new Set(was.wires.filter(w => shown.has(w.to) && !was.wires.some(q => q.from === w.from && stays(old.get(q.to)))).map(w => w.from));
  for (const n of was.nodes) if (!used.has(n.id) && (n.bypass || (!shown.has(n.id) && !wired.has(n.id)))) nodes.push(structuredClone(n));
  const there = new Set(nodes.map(n => n.id));
  for (const w of was.wires) if (there.has(w.from) && there.has(w.to) && !wires.some(q => q.from === w.from && q.to === w.to && q.port === w.port) && (old.get(w.from)?.bypass || old.get(w.to)?.bypass || (!used.has(w.to) && !shown.has(w.to)))) wires.push({ ...w, id: `w_${wires.length + 1}` });
  const mode = one(MODES, form.mode, original?.playback?.mode || "oneshot", "mode"), anchor = one(ANCHORS, form.anchor, original?.anchor?.type || (mode === "travel" ? "caster_to_target" : "weapon"), "anchor"), frames = int(form.frames, 4, 96, original?.playback?.frames || (mode === "loop" ? 24 : 12), "frames"), elements = (Array.isArray(form.elements) ? form.elements : original?.elements || []).filter(e => ELEMENT_IDS.includes(e) || void say(`elements: "${text(String(e), 20)}" isn't one of ${ELEMENT_IDS.join(", ")}`));
  if (mode === "travel" && !nodes.some(n => n.type === "projectile" || n.type === "beam")) say('mode "travel" (goes forward) needs a projectile or beam layer');
  if (mode === "loop" && nodes.some(n => n.type !== "emitter" && SHAPES.includes(n.type) && !n.bypass)) say('mode "loop": only emitter layers close seamlessly, the others jump when they start again');
  const file = {
    ...(original ? structuredClone(original) : { format: "vfx-file/1" }), name: text(form.name, 60) || original?.name || "新特效", category: one(CATEGORIES, form.category, original?.category || "other", "category"), subtype: text(form.subtype, 20) || original?.subtype || "", elements, pipeline: "pixel",
    playback: { ...(original?.playback || {}), mode, frames, fps: int(form.fps, 6, 60, original?.playback?.fps || 24, "fps") }, anchor: { offset: [0, 0], scale: 1, ...(original?.anchor || {}), type: anchor }, graph: { nodes, wires },
    stage: { scene: "cathedral", actor: "swordsman", target: "dummy", zoom: 2, ...(original?.stage || {}), triggerFrame: form.hit === undefined || form.hit === null ? original?.stage?.triggerFrame ?? Math.round(frames / 3) : int(form.hit, 1, 96, 4, "hit") - 1 }
  };
  return { file, problems };
}

// ─── the guide ─────────────────────────────────────────────────────────────────

const ranges = fields => Object.entries(fields).map(([k, r]) => `${k} ${r.is === "number" ? `${r.lo}..${r.hi}` : r.is === "one" ? r.list.join("|") : r.is === "point" ? "[x, y]" : r.is === "points" ? `${r.n[0]} points` : r.is === "bool" ? "true|false" : r.is === "width" ? "pixels, or { start, peak, end, peakAt }" : r.is === "behind" ? "0..1 or null" : ""}`).join(", ");
export const formText = f => { const { layers, ...head } = f; return `${JSON.stringify(head).slice(0, -1)},"layers":[\n${layers.map(l => `  ${JSON.stringify(l)}`).join(",\n")}\n]}`; };

export function effectGuide(registry, examples = [], sizes = null) {
  const list = (t, more = () => "") => registry.list(t).map(a => `- ${a.id}: ${text(a.name, 20)}${a.description ? `, ${text(a.description, 70)}` : ""}${more(a)}`).join("\n");
  return `You write ONE pixel effect as a JSON object; the workbench draws it (and makes its sound). The form:
{ "name": "名字（中文）", "category": ${CATEGORIES.map(c => `"${c}"`).join(" | ")}, "subtype": "挥砍", "elements": [${ELEMENT_IDS.map(e => `"${e}"`).join(", ")}: the ones that fit],
  "mode": "oneshot" | "loop" (aura, goes round) | "travel" (goes forward, needs a projectile or beam), "frames": 12, "fps": 24, "anchor": ${ANCHORS.map(c => `"${c}"`).join(" | ")}, "hit": the frame on which it hits (set_action_effects puts exactly this one on the action's frame),
  "layers": [ { "type": …, "palette": …, "texture"?, "element"?, "traits"?: [ … ], "data": { … } }, … ] }

THE CANVAS is 128 x 128 pixels, x to the right, y DOWN, for a figure 54 pixels high that faces RIGHT. Frames count from 1, at the effect's own speed (24 per second); an action has another speed (10 to 14). You never convert: set_action_effects puts the effect's "hit" (align hit) or its first frame (align start) on the frame of the action you name, and the rest follows by time.
Where the figure stands: anchor weapon or caster: feet at [54, 104], middle [54, 77]. Anchor body: feet [64, 105], middle [64, 78]. Anchor target: that is the one who gets hit, middle [64, 78]. Ground: the place on the ground is [64, 94]. caster_to_target: the projectile's or beam's start is at the hand.

LAYERS, drawn one over the other, 1 to 4 are enough. Put the main thing first, small extras (sparks) after it.
- ribbon: a sword stroke or any curved band. center = 4 points of a cubic Bézier from the tail to the tip, the stroke grows along it; width at the thickest place; flip = which side is the sharp bright one; behind 0.4 = the first 40 % of it lies behind the figure. Takes a texture. data: ${ranges(FIELDS.ribbon)}
- projectile: something that flies from start to end with a tail. data: ${ranges(FIELDS.projectile)}. Takes a texture for the tail.
- beam: a laser from start to end: charges, holds, fades. data: ${ranges(FIELDS.beam)}
- emitter: a seamless loop round a place (for mode "loop"): shield = sphere, orbit = things circling, rise = flames or lights going up, frost, heal. data: ${ranges(FIELDS.emitter)}
- body: a ready animated burst, "body": one of the list below. data: ${ranges(FIELDS.body)} 
  peakFrame = the frame on which it is to be SEEN at its strongest, usually the same as "hit" (the workbench starts it earlier by the delay given in the list), or frameStart = when it begins. offsetX / offsetY: its middle, measured from the middle of the canvas [64, 64], NOT from the hand or the weapon: for the tip of a stroke that ends at [90, 100] it is 26, 36. Its size is in the list: set scale so that it fits the figure (54 high)
- custom_shape: strokes drawn by hand: data.curves = [{ ${ranges(CURVE).replace("brushId ", "brushId a texture")} }]

"palette" gives a layer its 7 colours; without one it takes the colours of its element or body. "element" adds particles of fire, ice … to a layer, in one of two ways: "element": "ice" (in the layer's colours) or "element": { "id": "ice", "palette": "azure" } (in colours of their own). "traits" change how it looks: "cross_flare", or { "id": "cross_flare", "params": { … }, "element": … }.

PALETTES\n${list("palette")}
TEXTURES\n${list("texture")}
ELEMENTS\n${list("element")}
TRAITS\n${list("trait", a => ` (${Object.entries(a.params || {}).map(([k, p]) => `${k} ${p.min}..${p.max}`).join(", ")})`)}
BODIES\n${list("body", a => { const z = sizes?.get(a.id); return ` (${a.durationSec || 0.8} s${z ? `; strongest ${z.after} frames after its start, then ${z.w} x ${z.h} pixels at scale 1` : ""})`; })}

WHAT LOOKS GOOD next to a small pixel figure
- 1 to 1.5 times as high as the figure (54 to 80 pixels). Never fill the canvas.
- Fast: a slash is there at once, at its biggest in frame 3 to 5, gone by frame 10 to 13. A hit flashes 2 frames and scatters for 8. No empty frames at the start.
- One clear shape, one palette (a second one only for sparks). Few traits: 0 to 2.
- Dark rims and white cores come by themselves.

EXAMPLES (built in, known to look right)\n${examples.map(formText).join("\n")}

Then call try_effect with the object and LOOK at the picture.`;
}
