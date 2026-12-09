/**
 * Animations drawn by the image model, for other AIs (tool draw_animation, mcp/tools-rest.mjs): what the character page does, with the same prompts and the same cutting
 * (shared/char-draw.js). A cell = one action in one view. Mirrored views come along by themselves, the animation is put into the asset, one entry for undo_last.
 *   POST cells  { who, action?, view? }                                       what there is, with a picture of one
 *   POST cell_draw { who, action, view?, name?, describe?, frames?, fps?, loop?, make?, step?, pictures?, note?, prompt?, style?, service?, model?, dry?, replace_drawn? }
 *        a walk is 2 (front, back) or 4 poses, a picture each; other actions are one picture; "breathe" needs none. As on the page, a pose that was drawn wrong is drawn
 *        once more and the better one is kept; still wrong: it is named, step: n draws only that one again
 *   POST cell_cut  { who, action, view?, pictures?, frames?, replace_drawn? }  cuts the pictures there are (or others: import_image) again
 *   POST cell_edit { who, action, view?, order?, shift?, pictures?, hands?, fps?, loop? }   frames by number, the hand of every frame
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import * as C from "../shared/character.js";
import * as D from "../shared/char-draw.js";
import * as HD from "../shared/hands.js";
import { decodePng, encodePng } from "./png.mjs";
import { fail, one, find, undoable, intoAsset, intoNow } from "./mcp-routes.mjs";
import { now, ask, calmly } from "./heavy.mjs";
import { HANDS_V, revOf } from "./rig-routes.mjs";
import { SETTINGS, directionsOf, drawImages, picture, pickService, start, enlarge, dataUrl } from "./pictures.mjs";
import { noteChange } from "./changes.mjs";

const given = v => v !== undefined && v !== null && v !== "", low = s => String(s ?? "").trim().toLowerCase(), LAYERS = ["back", "front"];
const int = (v, lo, hi, name) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw fail(400, `${name} 要是 ${lo} 到 ${hi} 的整数`); return n; };
const num = (v, lo, hi, name) => { const n = Number(v); if (typeof v === "boolean" || !Number.isFinite(n) || n < lo || n > hi) throw fail(400, `${name} 要在 ${lo} 到 ${hi} 之间`); return n; };
const idOf = s => low(s).replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

function load(ctx, b) {
  const a = find(ctx.store, b.who), { dir, work, frames } = directionsOf(ctx, a.id), v = a.versions.find(x => x.v === a.current) || a.versions.at(-1), im = decodePng(fs.readFileSync(path.join(dir, v.file))), concept = C.frameFromRegion(im.rgba, im.w, im.h);
  if (!concept) throw fail(422, "定稿图是空的");
  const kind = ctx.loadPresets().kinds.find(k => k.id === a.kind), own = Array.isArray(kind?.actions) && kind.actions.length && kind.actions.every(x => x && typeof x === "object") ? kind.actions : null;
  // (nobody has set it up on the page: as many views as its kind has, like the page)
  const settings = D.migrateSettings(work.settings || (kind?.directions ? { v: SETTINGS.v, directions: kind.directions } : {}), SETTINGS), set = C.DIRECTION_SETS[settings.directions] || C.DIRECTION_SETS[4];
  return { a, dir, work, settings, set, concept, palette: C.paletteOf(concept.rgba), actions: D.migrateActions((work.actions?.length ? work.actions : own || C.DEFAULT_ACTIONS).map(x => ({ ...x }))), prompts: { ...C.DEFAULT_PROMPTS, ...(work.prompts?.version === C.PROMPTS_VERSION ? work.prompts : {}) }, stand: d => frames[d]?.f || (set.length === 1 ? concept : null) };
}
const actionIn = (s, q) => s.actions.find(x => x.id === q) || s.actions.find(x => low(x.name) === low(q) || low(x.id) === low(q));
function need(s, q) { const x = actionIn(s, q); if (!x) throw fail(404, `没有动作「${one(q)}」。有：${s.actions.map(y => `${y.id}（${one(y.name)}）`).join("、")}`); return x; }
/** the view that is drawn: a mirrored one is its source, as on the page */
function viewOf(s, v) {
  const d = given(v) ? low(v) : "right";
  if (!s.set.includes(d)) throw fail(400, Object.hasOwn(C.DIRECTIONS, d) ? `这个人物没有「${C.DIRECTIONS[d].name}」这个方向，先用 directions 做` : `没有方向「${one(v)}」。有：${s.set.join("、")}`);
  return D.mirrorSource(d, s.set, s.settings.mirror) || d;
}
const keyOf = (x, d) => `${x.id}|${d}`, isRig = c => c?.mode === "rig" && Boolean(c.file), drawn = c => Boolean(c?.file) && c.mode !== "rig";
const framesOf = (s, c) => { const im = decodePng(fs.readFileSync(path.join(s.dir, c.file))); return C.framesFromStrip(im.rgba, im.w, im.h, c.frameW, c.count, c.cx, c.base); };
const handsFor = (s, x, d, frames, old) => { const g = D.guessHands(frames, d, x, (s.stand(d) || s.concept).by + 1); return frames.map((_, i) => HD.cleanHand(old?.[i]) || g[i]); };
/** what a cell is now: when it is something else after a long order, he (or somebody) changed it */
const stamp = (s, k) => { const c = s.work.cells?.[k]; return c?.file ? `${JSON.stringify(c)}${createHash("sha1").update(fs.readFileSync(path.join(s.dir, c.file))).digest("hex")}` : ""; };

const screen = h => HD.normAngle(h.flip ? h.angle + 180 : h.angle);
/** frames with a cross on every hand; the numbers are pixels from the middle of the feet: x to the right, y up */
function view(frames, hands) {
  const cv = C.canvasFor(frames, 4), pics = frames.map((f, i) => { const p = C.placeFrame(f, cv), o = p.rgba, h = hands?.[i] && HD.handToFrame(hands[i], cv); if (h) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = Math.floor(h.x) + dx, Y = Math.floor(h.y) + dy; if (X >= 0 && Y >= 0 && X < cv.w && Y < cv.h) o.set([255, 70, 200, 255], (Y * cv.w + X) * 4); } return o; });
  return { png: Buffer.from(now("frameSheet", { frames: pics, w: cv.w, h: cv.h, cx: cv.cx, base: cv.base }).png).toString("base64"), frames: frames.length, hands: (hands || []).map((h, i) => ({ frame: i + 1, x: Math.round(h.dx), y: Math.round(-h.dy), angle: screen(h), behind: h.behind })) };
}

/**
 * Puts a cell and its mirror images into the work and into the asset. cell: { frames, hands, mode?, rawFile, rawFiles?, rows, warnings, prompt?, stepNote? }
 * x: the action as it should be (its frames per second … are his settings too). was: stamp() when the work began
 */
async function put(ctx, s0, x, d, cell, { text, was }) {
  // everything read, looked at and worked out in one go, right before it is written
  const { a, dir, twins, views, files, layers, pics, next } = await calmly(() => {
    const s = load(ctx, { who: s0.a.id }), { a, dir, work } = s, k = keyOf(x, d);
    if (was !== undefined && stamp(s, k) !== was) throw fail(409, "这一格在这段时间里改过了，没有动它", { cell_changed: true });
    // (a baked animation has both sides, also when the page shows only one: the other side may not stay the old one)
    const twins = Object.entries(C.MIRROR_OF).filter(([m, src]) => src === d && ((s.settings.mirror && s.set.includes(m)) || isRig(work.cells?.[`${x.id}|${m}`]) || (a.animations || []).some(q => q.id === `${x.id}_${m}`))).map(([m]) => m);
    const all = [[d, { ...cell, mirrored: false, status: "done" }], ...twins.map(m => [m, D.mirroredCell(cell, cell.hands)])], views = all.map(([v]) => v), cells = { ...(work.cells || {}) }, pics = [];
    const layers = views.flatMap(v => LAYERS.flatMap(l => [`char/cell_${x.id}_${v}_${l}.png`, `anim_${x.id}_${v}_${l}.png`]));
    const files = [...new Set(["char/work.json", "asset.json", ...views.flatMap(v => [`char/cell_${x.id}_${v}.png`, `anim_${x.id}_${v}.png`]), ...layers, ...fs.readdirSync(dir).filter(f => /^anim_.+\.png$/i.test(f))])];
    for (const [v, c] of all) {
      const cv = C.canvasFor(c.frames, 1), st = C.stripFromFrames(c.frames, cv), file = `char/cell_${x.id}_${v}.png`;
      pics.push([file, encodePng(st.w, st.h, st.rgba)]);
      cells[`${x.id}|${v}`] = { rawFile: c.rawFile || null, rows: c.rows || 1, mirrored: Boolean(c.mirrored), warnings: c.warnings || [], status: "done", error: "", frameW: cv.w, frameH: cv.h, count: c.frames.length, cx: cv.cx, base: cv.base, prompt: c.prompt || "", file, ...(c.mode ? { mode: c.mode } : {}), ...(c.mode === "steps" ? { rawFiles: c.rawFiles } : {}), ...(c.stepNote ? { stepNote: c.stepNote } : {}), handsV: HANDS_V, hands: c.hands.map(HD.cleanHand) };
    }
    const actions = s.actions.some(q => q.id === x.id) ? s.actions.map(q => (q.id === x.id ? x : q)) : [...s.actions, x];
    intoNow(ctx, a.id, [x.id], { views, ahead: { files: pics, cells } });
    return { a, dir, twins, views, files, layers, pics, next: { ...work, actions, cells } };
  }), at = f => path.join(dir, f), info = { id: a.id, name: a.name, what: "cells", act: x.id, actName: one(x.name), text };
  const { n, out } = await undoable(ctx, files.map(at), info, async () => {
    fs.mkdirSync(at("char"), { recursive: true });
    for (const [file, png] of pics) fs.writeFileSync(at(file), png);
    for (const f of layers) fs.rmSync(at(f), { force: true });
    fs.writeFileSync(at("char/work.json"), JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2));
    return { saved: await intoAsset(ctx, a.id, [x.id], { views }) };
  });
  const rev = revOf(dir);
  noteChange({ by: "mcp", ...info, rev, undo: n, cells: views.map(v => `${x.id}|${v}`) });
  return { id: a.id, name: one(a.name), rev, undo: n, text, action: x.id, action_name: one(x.name), view: d, mirrored: twins, warnings: cell.warnings || [], fps: x.fps, loop: Boolean(x.loop), ...await calmly(() => view(cell.frames, cell.hands)), ...(out.saved.grown ? { grown: true } : {}) };
}

/** what the AI wants of the action itself; a new one needs a name and a description */
function wanted(s, b) {
  let x = actionIn(s, b.action);
  if (!x) {
    const id = idOf(b.action);
    if (!given(b.describe) && b.make !== "breathe") need(s, b.action);
    if (!id) throw fail(400, "新动作的 action 要是英文名，比如 jump；中文名写在 name 里");
    if (s.actions.some(q => q.id === id)) throw fail(409, `已经有动作「${id}」了`);
    if (s.actions.length >= 40) throw fail(400, "动作太多了（最多 40 个）");
    x = { id, name: one(b.name) || id, frames: 6, fps: 10, loop: false, make: "strip", prompt: "" };
  }
  x = { ...x };
  if (given(b.name)) x.name = one(b.name).slice(0, 40);
  if (given(b.make)) { if (!["strip", "steps", "breathe"].includes(b.make)) throw fail(400, "make 是 strip、steps 或 breathe"); x.make = b.make; } else x.make = C.actionMake(x);
  if (given(b.describe)) x.prompt = String(b.describe).trim();
  if (given(b.fps)) x.fps = int(b.fps, 1, 60, "fps");
  if (typeof b.loop === "boolean") x.loop = b.loop;
  if (x.make === "steps") x.frames = C.STEP_FRAMES; else if (x.make === "breathe") x.frames = C.BREATHE_FRAMES; else if (given(b.frames)) x.frames = int(b.frames, 1, 32, "frames");
  return x;
}
/** drawn (or edited) frames of his: only when he agreed. A skeleton's animation can be baked again at any time */
function keep(s, x, d, b) {
  const c = s.work.cells?.[keyOf(x, d)];
  if (b.replace_drawn === true) return;
  if (drawn(c)) throw fail(409, `「${one(x.name)}」的${C.DIRECTIONS[d].name}已经有画好的帧了，换掉就没有了。先问用户，他同意了再带 replace_drawn: true`, { drawn: [x.id] });
}
const standOf = (s, d) => { const f = s.stand(d); if (!f) throw fail(400, `「${C.DIRECTIONS[d].name}」还没有站立图，先用 directions 画这个方向`); return f; };
const rawOf = (ctx, id) => { const p = picture(ctx, id); if (p.clean) throw fail(400, `「${p.id}」是整理过的小图。这里要原图（r… 开头的，generate_image 或 import_image 给的）`); return p; };
const breathe = (s, x, d) => { const frames = C.breatheCycle(standOf(s, d)); return { frames, hands: handsFor(s, x, d, frames), mode: "breathe", rows: 1, warnings: [] }; };
function walkCell(ctx, s, x, d, raws, stepNote) {
  // (a picture with no figure in it is one that was drawn wrong: the other poses are good)
  const stand = standOf(s, d), steps = raws.map((id, i) => { const raw = rawOf(ctx, id); try { return now("oneStep", raw, stand, C.stepBob(i, raws.length), s.settings, s.palette); } catch { return { bad: true, warnings: [] }; } }), w = C.stepWalk(steps, stand);
  return { cell: { frames: w.frames, hands: handsFor(s, x, d, w.frames), mode: "steps", rawFile: raws[0], rawFiles: raws, rows: 1, warnings: w.warnings, stepNote }, wrong: w.bad.map((b, i) => (b ? i + 1 : 0)).filter(Boolean) };
}
function stripCell(ctx, s, x, d, raw, count, { rows, cols }, prompt = "") {
  const p = rawOf(ctx, raw), r = now("strip", p.rgba, p.w, p.h, { count, rows, cols, ...D.procOpts(s.settings, s.palette, standOf(s, d).by + 1) });
  return { frames: r.frames, hands: handsFor(s, x, d, r.frames), rawFile: raw, rows, warnings: r.warnings, prompt };
}
function styleOf(ctx, q) {
  if (!given(q)) return null;
  const all = ctx.loadStyles(), st = all.find(x => x.id === q) || all.find(x => low(x.name) === low(q));
  if (!st) throw fail(404, `没有风格「${one(q)}」。有：${all.map(x => one(x.name)).join("、") || "一个都没有"}`);
  return st;
}
const label = (x, d) => `「${one(x.name)}」${C.DIRECTIONS[d].name}`;

export const POST = {
  cells(ctx, b) {
    const s = load(ctx, b), cells = s.work.cells || {}, state = c => (!c?.file ? "none" : c.mode === "rig" ? "skeleton" : c.mirrored ? "mirrored" : c.mode === "breathe" ? "breathe" : "drawn"), x = given(b.action) ? need(s, b.action) : null, d = x && (given(b.view) ? low(b.view) : "right"), c = x && cells[keyOf(x, d)];
    if (x && !Object.hasOwn(C.DIRECTIONS, d)) throw fail(400, `没有方向「${one(b.view)}」`);
    const head = { id: s.a.id, name: one(s.a.name), rev: revOf(s.dir), views: s.set, missing: s.set.filter(v => !s.stand(D.mirrorSource(v, s.set, s.settings.mirror) || v)), actions: s.actions.map(y => ({ id: y.id, name: one(y.name), make: C.actionMake(y), frames: y.frames, fps: y.fps, loop: Boolean(y.loop), cells: Object.fromEntries(Object.keys(C.DIRECTIONS).filter(v => s.set.includes(v) || cells[keyOf(y, v)]?.file).map(v => [v, state(cells[keyOf(y, v)])])) })) };
    if (!x) return head;
    if (!c?.file) throw fail(404, `${label(x, d)}还没有画`);
    const frames = framesOf(s, c), hands = c.noHands ? null : handsFor(s, x, d, frames, c.handsV === HANDS_V ? c.hands : null);
    return { ...head, cell: { action: x.id, action_name: one(x.name), view: d, state: state(c), describe: x.prompt || "", note: c.stepNote || "", pictures: c.rawFiles || (c.rawFile ? [c.rawFile] : []), warnings: c.warnings || [], fps: c.fps || x.fps, loop: Boolean(c.loop ?? x.loop), ...view(frames, hands) } };
  },

  async cell_draw(ctx, b) {
    const s = load(ctx, b), x = wanted(s, b), d = viewOf(s, b.view), k = keyOf(x, d), old = s.work.cells?.[k], stand = standOf(s, d), note = given(b.note) ? String(b.note).trim() : "", n = C.stepPoses(d).length;
    if (b.dry !== true) keep(s, x, d, b);
    if (x.make === "breathe") { if (b.dry === true) return { dry: true, count: 0, prompts: [] }; return put(ctx, s, x, d, breathe(s, x, d), { text: `做了${label(x, d)}的呼吸` }); }
    const steps = x.make === "steps", extra = steps ? note || old?.stepNote || "" : "", o = { settings: steps || !note ? s.settings : { ...s.settings, note: [s.settings.note, note].filter(Boolean).join(" ") }, prompts: s.prompts, style: styleOf(ctx, b.style), height: stand.by + 1, extra };
    let raws = [null], orders;
    if (steps) {
      if (given(b.prompt)) throw fail(400, "走路是一个姿势一张图，提示词是固定的：要加的话写在 note 里");
      raws = Array(n).fill(null);
      if (given(b.step)) { const i = int(b.step, 1, n, "step"); if (old?.mode !== "steps" || old.rawFiles?.length !== n) throw fail(400, "这一格没有一个一个画的姿势，不能只重画一个"); raws = old.rawFiles.slice(); raws[i - 1] = null; }
      if (b.pictures !== undefined) { if (!Array.isArray(b.pictures) || b.pictures.length !== n) throw fail(400, `pictures 要 ${n} 个，按顺序：${C.stepNames(n).join("、")}；要画的那个写空的 ""`); raws = b.pictures.map(p => (given(p) ? rawOf(ctx, p).id : null)); }
      orders = raws.map((r, i) => (r ? null : { i, name: C.stepNames(n)[i], size: { cols: 1, rows: 1 }, ...D.stepOrder(d, i, stand, o) })).filter(Boolean);
      if (!orders.length) throw fail(400, "图都有了，不用画：用 action \"cut\"");
    } else {
      if (given(b.step)) throw fail(400, "这个动作是一张图画完所有帧，没有 step");
      if (given(b.pictures)) throw fail(400, "有图了就用 action \"cut\"");
      if (!x.prompt && !given(b.prompt)) throw fail(400, "describe 要写：这个动作一帧一帧是什么姿势（英文）");
      orders = [{ i: 0, name: one(x.name), size: C.gridFor(x.frames, s.settings.layout), prompt: given(b.prompt) ? String(b.prompt) : D.stripPrompt(x, d, o), refs: [C.placeFrame(stand, C.canvasFor([stand], 4))] }];
    }
    const pick = pickService(ctx, b.service, b.model);
    if (b.dry === true) return { dry: true, count: orders.length, service: one(pick.service.name), model: pick.model, prompts: orders.map(q => ({ name: q.name, prompt: q.prompt })) };
    const was = stamp(s, k);
    return start(async () => {
      const errors = [], got = [];
      let made = 0;
      await Promise.all(orders.map(async q => {
        try {
          const draw = async () => { made++; const r = await drawImages(ctx, { prompt: q.prompt, n: 1, size: s.settings.size === "fit" ? C.sizeForGrid(q.size) : s.settings.size, refImages: q.refs.map(im => dataUrl(enlarge(D.solidRef(im, s.settings.bg), 512))), service: pick.service.id, model: pick.model, transparent: s.settings.bg === "transparent", meta: { subject: `${one(s.a.name)}：${label(x, d)} ${q.name}`, kind: s.a.kind } });
            if (!r.images[0]) throw new Error(r.errors.join("；") || "没有图");
            got.push(r.images[0].file);
            return r.images[0].file;
          }, match = async file => { try { const c = await ask("oneStep", await calmly(() => rawOf(ctx, file)), stand, q.bob, s.settings, s.palette); return c.bad ? c.match : -1; } catch { return Infinity; } };
          raws[q.i] = await draw();
          const off = steps ? await match(raws[q.i]) : -1;
          if (off >= 0) { const again = await draw().catch(() => null); if (again && await match(again) < off) raws[q.i] = again; }
        } catch (err) { errors.push(`${q.name}：${err.message}`); }
      }));
      const bill = { made, got, errors, service: one(pick.service.name), model: pick.model };
      // (whatever goes wrong from here on: the pictures that came are kept, their names are in the answer)
      const kept = why => fail(502, `${why}。要 ${made} 张，来了 ${got.length} 张${got.length ? `，都留着：${steps ? `pictures ${JSON.stringify(raws.map(r => r || ""))}` : got.join("、")}` : ""}`, { pictures: raws.map(r => r || ""), made });
      if (errors.length) throw kept(`没画全：${errors.join("；")}`);
      try {
        let cell, wrong = [];
        if (steps) ({ cell, wrong } = await calmly(() => walkCell(ctx, s, x, d, raws, extra))); else cell = await calmly(() => stripCell(ctx, s, x, d, raws[0], x.frames, orders[0].size, given(b.prompt) ? orders[0].prompt : ""));
        return { ...await put(ctx, s, x, d, cell, { text: `用 AI 画了${label(x, d)}`, was }), ...bill, wrong };
      } catch (err) { throw kept(err.message); }
    }, b.wait_ms);
  },

  async cell_cut(ctx, b) {
    const s = load(ctx, b), x = wanted(s, b), d = viewOf(s, b.view), old = s.work.cells?.[keyOf(x, d)], n = C.stepPoses(d).length, text = `重新整理了${label(x, d)}`;
    keep(s, x, d, b);
    if (x.make === "breathe") return put(ctx, s, x, d, breathe(s, x, d), { text });
    if (b.pictures !== undefined && (!Array.isArray(b.pictures) || !b.pictures.length)) throw fail(400, "pictures 是图的名字，比如 [\"r20261208_1a2b3c4d.png\"]");
    const raws = b.pictures || (x.make === "steps" ? old?.rawFiles : old?.rawFile && [old.rawFile]);
    if (!raws?.length) throw fail(400, "这一格没有原图可以切。把图交进来：pictures（import_image 或 generate_image 给的 r… 名字）");
    if (x.make === "steps") { if (raws.length !== n) throw fail(400, `这个方向的走路要 ${n} 张，按顺序：${C.stepNames(n).join("、")}`); const { cell, wrong } = walkCell(ctx, s, x, d, raws.map(r => rawOf(ctx, r).id), old?.stepNote || ""); return { ...await put(ctx, s, x, d, cell, { text }), wrong }; }
    if (raws.length !== 1) throw fail(400, "这个动作要一张图，所有的帧都在上面");
    const count = given(b.frames) ? x.frames : b.pictures ? x.frames : old.count, grid = b.pictures ? C.gridFor(count, s.settings.layout) : { rows: Math.min(count, old.rows || 1) }, rows = given(b.rows) ? int(b.rows, 1, count, "rows") : grid.rows;
    return put(ctx, s, x, d, stripCell(ctx, s, x, d, rawOf(ctx, raws[0]).id, count, { rows, cols: Math.ceil(count / rows) }, b.pictures ? "" : old.prompt), { text });
  },

  async cell_edit(ctx, b) {
    const s = load(ctx, b), d = viewOf(s, b.view), x = { ...need(s, b.action) }, c = s.work.cells?.[keyOf(x, d)];
    if (isRig(c)) throw fail(400, "这个动作是骨骼做的：用 edit_frames 改");
    if (!drawn(c)) throw fail(404, `${label(x, d)}还没有画`);
    let frames = framesOf(s, c), hands = handsFor(s, x, d, frames, c.handsV === HANDS_V ? c.hands : null);
    const did = [], each = (o, what, fn) => { if (!o || typeof o !== "object" || Array.isArray(o) || !Object.keys(o).length) throw fail(400, `${what} 要像 { "3": … }，数字是第几帧`); for (const [f, v] of Object.entries(o)) fn(int(f, 1, frames.length, `${what} 的帧`) - 1, v); did.push(what); };
    if (b.order !== undefined) {
      if (!Array.isArray(b.order) || !b.order.length || b.order.length > 256) throw fail(400, "order 是帧号，比如 [1, 2, 2, 4]：没写的删掉，写两次的复制");
      const o = b.order.map(f => int(f, 1, frames.length, "order") - 1);
      frames = o.map(i => C.cloneFrame(frames[i])); hands = o.map(i => ({ ...hands[i] })); did.push("order");
    }
    if (b.pictures !== undefined) each(b.pictures, "pictures", (i, v) => { const p = picture(ctx, v); if (!p.clean) throw fail(400, "换一帧要整理过的小图（c… 开头的，cleanup_image 给的）"); const f = C.frameFromRegion(p.rgba, p.w, p.h); if (!f) throw fail(400, "这张图是空的"); frames[i] = f; hands[i] = handsFor(s, x, d, [f])[0]; });
    if (b.shift !== undefined) each(b.shift, "shift", (i, v) => { if (!Array.isArray(v) || v.length !== 2) throw fail(400, "shift 要像 { \"3\": [1, 0] }：往右、往上几个像素"); const dx = int(v[0], -64, 64, "shift"), dy = -int(v[1], -64, 64, "shift"), f = frames[i]; f.ax -= dx; f.by -= dy; hands[i] = HD.cleanHand({ ...hands[i], dx: hands[i].dx + dx, dy: hands[i].dy + dy }); });
    if (b.hands === "guess") { hands = handsFor(s, x, d, frames); did.push("hands"); } else if (b.hands !== undefined) {
      const set = (i, v) => { if (!v || typeof v !== "object") throw fail(400, "hands 要像 { \"3\": { x, y, angle, behind, flip } }"); const h = { ...hands[i] }, t = given(v.angle) ? num(v.angle, -360, 360, "angle") : screen(h); if (given(v.x)) h.dx = num(v.x, -256, 256, "x"); if (given(v.y)) h.dy = -num(v.y, -256, 256, "y"); if (typeof v.behind === "boolean") h.behind = v.behind; if (typeof v.flip === "boolean") h.flip = v.flip; h.angle = HD.normAngle(h.flip ? t + 180 : t); hands[i] = HD.cleanHand(h); };
      const { all, ...rest } = b.hands && typeof b.hands === "object" ? b.hands : {};
      if (all !== undefined) { frames.forEach((_, i) => set(i, all)); did.push("hands"); }
      if (all === undefined || Object.keys(rest).length) each(all === undefined ? b.hands : rest, "hands", set);
    }
    if (given(b.fps)) { x.fps = int(b.fps, 1, 60, "fps"); did.push("fps"); }
    if (typeof b.loop === "boolean") { x.loop = b.loop; did.push("loop"); }
    if (!did.length) throw fail(400, "没说要改什么：order、shift、pictures、hands、fps、loop");
    return put(ctx, s, x, d, { frames, hands, mode: c.mode, rawFile: c.rawFile, rawFiles: c.rawFiles, rows: c.rows, warnings: [], prompt: c.prompt, stepNote: c.stepNote }, { text: `改了${label(x, d)}的帧` });
  }
};
