/**
 * 人物动画: a finished character picture (定稿) → directions → animations (default 移动 / 攻击 / 死亡 / 待机).
 *   #/character            pick a character from the library, or upload a picture
 *   #/character/<assetId>  work on that character
 */
import { h, api, toast, navigate, generateImages, modal, esc } from "./util.js";
import { loadRgba, rgbaToDataUrl, drawScaled, fitScale, enlargeToDataUrl, fileToDataUrl } from "./imageio.js";
import { servicePicker } from "./widgets.js";
import { pixelize } from "/shared/pixelize.js";
import * as C from "/shared/character.js";

const LS = "pp.character.v1";
let S = null;          // state of the open character
let ticker = 0;        // preview animation timer

export function leave() {
  if (ticker) cancelAnimationFrame(ticker);
  ticker = 0;
  if (S) { S.stop = true; S.aborts.forEach(a => a.abort()); flushSave(); }
  S = null;
}

export async function render(el, { arg }) {
  leave();
  if (arg) return renderCharacter(el, arg);
  return renderPick(el);
}

// ─── pick a character ──────────────────────────────────────────────────────────

async function renderPick(el) {
  const { assets } = await api("/api/assets");
  const chars = assets.filter(a => a.kind === "character");
  const others = assets.filter(a => a.kind !== "character");
  const thumb = a => {
    const v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
    return h("div", { class: "thumb", onclick: () => navigate(`#/character/${a.id}`) },
      h("div", { class: "pic checker" }, h("img", { src: `/data/library/${a.id}/${v.file}`, class: "px" })),
      h("div", { class: "name" }, a.name, a.animations?.length ? h("span", { class: "tag accent", style: { marginLeft: "6px" } }, `${a.animations.length} 段动画`) : null));
  };
  const file = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  file.addEventListener("change", () => file.files[0] && uploadConcept(file.files[0]));
  el.append(
    h("div", { class: "card" },
      h("h3", {}, "人物动画"),
      h("p", { class: "muted" }, "先选一张人物定稿（全身、单个人物），再按它生成各个方向和动作。定稿可以在「出图」里做，类型选「人物（定稿）」，存进素材库。"),
      h("div", { class: "row" }, h("button", { class: "btn", onclick: () => file.click() }, "上传一张定稿图"), h("button", { class: "btn ghost", onclick: () => navigate("#/generate") }, "去出图做定稿"), file)),
    h("div", { class: "card" }, h("h3", {}, `人物（${chars.length}）`), chars.length ? h("div", { class: "thumbs" }, chars.map(thumb)) : h("div", { class: "muted" }, "素材库里还没有人物。")),
    others.length ? h("div", { class: "card" }, h("h3", {}, `其它素材（${others.length}）`), h("p", { class: "muted" }, "也可以拿这些当定稿。"), h("div", { class: "thumbs" }, others.map(thumb))) : null);
}

async function uploadConcept(f) {
  try {
    const url = await fileToDataUrl(f);
    let { rgba, w, h: H } = await loadRgba(url);
    // a big picture is an AI picture: turn it into real pixels first
    if (Math.max(w, H) > 160) ({ rgba, w, h: H } = pixelize(rgba, w, H, { colors: 24 }));
    const name = prompt("人物名字：", f.name.replace(/\.[^.]+$/, "")) || "人物";
    const { asset } = await api("/api/assets", { method: "POST", body: { name, kind: "character", pivot: "bottom", tags: ["人物"], png: rgbaToDataUrl(rgba, w, H), prompt: "" } });
    toast("定稿已存进素材库", "ok");
    navigate(`#/character/${asset.id}`);
  } catch (err) {
    toast(`上传失败：${err.message}`, "err");
  }
}

// ─── state ─────────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = { directions: 4, mirror: true, size: "1536x1024", bg: "magenta", keepPalette: true, note: "", parallel: 2 };
const key = (actionId, dir) => `${actionId}|${dir}`;
const dirSet = () => C.DIRECTION_SETS[S.settings.directions] || C.DIRECTION_SETS[4];
const mirrorSource = d => (S.settings.mirror && C.MIRROR_OF[d] && dirSet().includes(C.MIRROR_OF[d]) ? C.MIRROR_OF[d] : null);
const genDirs = () => C.directionsToGenerate(dirSet(), S.settings.mirror);

function allFrames() {
  const out = [S.concept];
  for (const d of dirSet()) if (S.dirs[d]?.frame) out.push(S.dirs[d].frame);
  for (const a of S.actions) for (const d of dirSet()) for (const f of S.cells[key(a.id, d)]?.frames || []) out.push(f);
  return out;
}

/** one canvas for everything, so every animation lines up the same */
function sharedCanvas() {
  return C.canvasFor(allFrames(), 1);
}

async function stripToFrames(url, meta) {
  const img = await loadRgba(url);
  const n = Math.max(1, meta.count || 1);
  const fw = meta.frameW || Math.floor(img.w / n);
  return C.framesFromStrip(img.rgba, img.w, img.h, fw, n, meta.cx ?? Math.floor(fw / 2), meta.base ?? img.h - 1);
}

async function loadState(id) {
  const { asset, work } = await api(`/api/character/${id}/work`);
  const v = asset.versions.find(x => x.v === asset.current) || asset.versions.at(-1);
  const img = await loadRgba(`/data/library/${id}/${v.file}?v=${asset.updatedAt}`);
  const concept = C.frameFromRegion(img.rgba, img.w, img.h);
  if (!concept) throw new Error("定稿图是空的");
  const saved = JSON.parse(localStorage.getItem(LS) || "{}");
  const s = {
    id, asset, concept,
    palette: C.paletteOf(concept.rgba),
    settings: { ...DEFAULT_SETTINGS, ...(saved.settings || {}), ...(work.settings || {}) },
    actions: (work.actions?.length ? work.actions : C.DEFAULT_ACTIONS).map(a => ({ ...a })),
    prompts: { ...C.DEFAULT_PROMPTS, ...(work.prompts || {}) },
    dirs: {}, cells: {},
    stop: false, aborts: new Set(), busy: 0, saveTimer: 0
  };
  for (const [d, m] of Object.entries(work.directions || {})) {
    s.dirs[d] = { ...m, frame: m.url ? (await stripToFrames(m.url, { count: 1, cx: m.cx, base: m.base }))[0] : null };
  }
  for (const [k, m] of Object.entries(work.cells || {})) {
    s.cells[k] = { ...m, frames: m.url ? await stripToFrames(m.url, m) : [] };
    if (s.cells[k].status === "running") s.cells[k].status = s.cells[k].frames.length ? "done" : "idle";
  }
  return s;
}

// ─── saving ────────────────────────────────────────────────────────────────────

function scheduleSave() {
  if (!S) return;
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(() => saveWork().catch(err => toast(`自动保存失败：${err.message}`, "err")), 700);
}

function flushSave() {
  if (S?.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = 0; saveWork().catch(() => {}); }
}

async function saveWork() {
  if (!S) return;
  S.saveTimer = 0;
  localStorage.setItem(LS, JSON.stringify({ settings: S.settings }));
  const cv = sharedCanvas();
  const directions = {};
  for (const [d, v] of Object.entries(S.dirs)) {
    if (!v) continue;
    const meta = { rawFile: v.rawFile || null, mirrored: Boolean(v.mirrored), warnings: v.warnings || [], status: v.status === "running" ? "idle" : v.status, error: v.error || "", cx: cv.cx, base: cv.base };
    if (v.frame) { const p = C.placeFrame(v.frame, cv); meta.png = rgbaToDataUrl(p.rgba, p.w, p.h); }
    directions[d] = meta;
  }
  const cells = {};
  for (const [k, v] of Object.entries(S.cells)) {
    if (!v) continue;
    const meta = { rawFile: v.rawFile || null, mirrored: Boolean(v.mirrored), warnings: v.warnings || [], status: v.status === "running" ? "idle" : v.status, error: v.error || "", prompt: v.prompt || "" };
    if (v.frames?.length) {
      const st = C.stripFromFrames(v.frames, cv);
      Object.assign(meta, { png: rgbaToDataUrl(st.rgba, st.w, st.h), frameW: cv.w, frameH: cv.h, count: v.frames.length, cx: cv.cx, base: cv.base });
    }
    cells[k] = meta;
  }
  await api(`/api/character/${S.id}/work`, { method: "PUT", body: { settings: S.settings, actions: S.actions, prompts: S.prompts, directions, cells } });
}

async function saveAnimations() {
  const cv = sharedCanvas();
  const animations = [];
  for (const a of S.actions) for (const d of dirSet()) {
    const c = S.cells[key(a.id, d)];
    if (!c?.frames?.length) continue;
    const st = C.stripFromFrames(c.frames, cv);
    animations.push({
      actionId: a.id, actionName: a.name, direction: d, directionName: C.DIRECTIONS[d].name,
      fps: a.fps, loop: a.loop, png: rgbaToDataUrl(st.rgba, st.w, st.h), frameW: cv.w, frameH: cv.h, count: c.frames.length, cx: cv.cx, base: cv.base
    });
  }
  if (!animations.length) throw new Error("还没有生成好的动画");
  const { asset } = await api(`/api/character/${S.id}/animations`, { method: "PUT", body: { animations } });
  S.asset = asset;
  await saveWork();
  return asset;
}

// ─── generation ────────────────────────────────────────────────────────────────

function bgPrompt() {
  return C.BACKGROUNDS[S.settings.bg] || C.BACKGROUNDS.magenta;
}

function directionsPrompt() {
  const list = genDirs();
  return C.buildPrompt(S.prompts.directions, {
    count: list.length,
    list: list.map((d, i) => `${i + 1}) ${C.DIRECTIONS[d].prompt}`).join(", "),
    bg: bgPrompt(), note: S.settings.note
  });
}

function stripPrompt(a, d) {
  return C.buildPrompt(S.prompts.strip, { count: a.frames, action: a.prompt, direction: C.DIRECTIONS[d].prompt, bg: bgPrompt(), note: S.settings.note });
}

function ensurePicked() {
  const p = S.picker.get();
  if (!p) { toast("先选 AI 服务和模型（没有就去「设置」里加）", "err"); return null; }
  return p;
}

const procOpts = refHeight => ({ palette: S.settings.keepPalette ? S.palette : null, colors: S.settings.keepPalette ? 0 : 16, refHeight });

async function runGenerate({ prompt, refFrame, count }) {
  const p = ensurePicked();
  if (!p) throw new Error("没选模型");
  const ac = new AbortController();
  S.aborts.add(ac);
  try {
    const ref = C.placeFrame(refFrame, C.canvasFor([refFrame], 2));
    const r = await generateImages({
      serviceId: p.serviceId, model: p.model, prompt, n: 1, size: S.settings.size,
      refImages: [enlargeToDataUrl(ref.rgba, ref.w, ref.h, 512)], signal: ac.signal
    });
    const raw = await loadRgba(r.images[0].url);
    const res = C.processStrip(raw.rgba, raw.w, raw.h, { count, ...procOpts(refFrame.by + 1) });
    return { ...res, rawFile: r.images[0].file };
  } finally {
    S.aborts.delete(ac);
  }
}

async function generateDirections() {
  if (!S || S.busy) return;
  if (!ensurePicked()) return;
  const set = dirSet();
  if (set.length === 1) {               // side view only: the concept is the direction
    S.dirs.right = { frame: C.cloneFrame(S.concept), status: "done", mirrored: false, warnings: [], fromConcept: true };
    drawAll(); scheduleSave(); return;
  }
  const list = genDirs();
  S.busy++;
  S.stop = false;
  for (const d of set) S.dirs[d] = { ...(S.dirs[d] || {}), status: "running", error: "" };
  drawAll();
  const prompt = S.prompts.directionsOverride?.trim() || directionsPrompt();
  try {
    const r = await runGenerate({ prompt, refFrame: S.concept, count: list.length });
    list.forEach((d, i) => { S.dirs[d] = { frame: r.frames[i], rawFile: r.rawFile, status: "done", mirrored: false, warnings: r.warnings, prompt }; });
    for (const d of set) {
      const src = mirrorSource(d);
      if (src && S.dirs[src]?.frame) S.dirs[d] = { frame: C.mirrorFrame(S.dirs[src].frame), status: "done", mirrored: true, warnings: [] };
    }
    toast(`方向做好了（${list.length} 个${S.settings.mirror ? "，左边是镜像的" : ""}）`, "ok");
  } catch (err) {
    for (const d of set) S.dirs[d] = { ...(S.dirs[d] || {}), status: "error", error: err.message };
    if (!/abort/i.test(err.message)) toast(`生成方向失败：${err.message}`, "err");
  } finally {
    S.busy--;
    drawAll(); scheduleSave();
  }
}

function deriveMirrors(actionId) {
  for (const d of dirSet()) {
    const src = mirrorSource(d);
    if (!src) continue;
    const c = S.cells[key(actionId, src)];
    if (c?.frames?.length) S.cells[key(actionId, d)] = { frames: c.frames.map(C.mirrorFrame), status: "done", mirrored: true, warnings: [], rawFile: c.rawFile };
  }
}

async function generateCell(a, d, { promptOverride } = {}) {
  const src = mirrorSource(d);
  if (src) { await generateCell(a, src, { promptOverride }); return; }
  const ref = S.dirs[d]?.frame || (dirSet().length === 1 ? S.concept : null);
  if (!ref) { S.cells[key(a.id, d)] = { ...(S.cells[key(a.id, d)] || {}), status: "error", error: "这个方向还没生成，先点「生成方向」" }; drawAll(); return; }
  const k = key(a.id, d);
  const prompt = promptOverride?.trim() || S.cells[k]?.prompt?.trim() || stripPrompt(a, d);
  S.cells[k] = { ...(S.cells[k] || {}), status: "running", error: "" };
  drawAll();
  try {
    const r = await runGenerate({ prompt, refFrame: ref, count: a.frames });
    S.cells[k] = { frames: r.frames, rawFile: r.rawFile, status: "done", warnings: r.warnings, prompt: promptOverride?.trim() ? prompt : (S.cells[k]?.prompt || ""), mirrored: false };
    deriveMirrors(a.id);
  } catch (err) {
    S.cells[k] = { ...(S.cells[k] || {}), status: /abort/i.test(err.message) ? "idle" : "error", error: /abort/i.test(err.message) ? "" : err.message };
  } finally {
    drawAll(); scheduleSave();
  }
}

async function generateAll({ redo = false } = {}) {
  if (!S || S.busy) return;
  if (!ensurePicked()) return;
  if (dirSet().length > 1 && genDirs().some(d => !S.dirs[d]?.frame)) { toast("先点「生成方向」，方向都有了再生成动画", "err"); return; }
  if (dirSet().length === 1 && !S.dirs.right?.frame) S.dirs.right = { frame: C.cloneFrame(S.concept), status: "done", warnings: [], fromConcept: true };
  const jobs = [];
  for (const a of S.actions) for (const d of genDirs()) {
    const c = S.cells[key(a.id, d)];
    if (redo || c?.status !== "done") jobs.push([a, d]);
  }
  if (!jobs.length) { toast("动画都生成好了；要重做某一格，点那一格的「重做」"); return; }
  S.busy++;
  S.stop = false;
  const total = jobs.length;
  let next = 0;
  const worker = async () => {
    while (!S?.stop && next < jobs.length) {
      const [a, d] = jobs[next++];
      await generateCell(a, d);
      progress(`动画：已处理 ${Math.min(next, total)} / ${total}`);
    }
  };
  progress(`动画：开始，共 ${total} 次请求`);
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, S.settings.parallel || 1)) }, worker));
  } finally {
    if (S) {
      S.busy--;
      const failed = jobs.filter(([a, d]) => S.cells[key(a.id, d)]?.status === "error").length;
      progress(S.stop ? "已停止" : `动画：完成 ${total - failed} / ${total}${failed ? `，${failed} 格失败（看格子里的原因）` : ""}`);
      drawAll();
    }
  }
}

function stopAll() {
  if (!S) return;
  S.stop = true;
  S.aborts.forEach(a => a.abort());
  progress("正在停止…");
}

// ─── page ──────────────────────────────────────────────────────────────────────

let progressEl = null, countEl = null, dirsEl = null, gridEl = null;

function progress(t) { if (progressEl) progressEl.textContent = t; }

function requestCount() {
  const dirsReq = dirSet().length > 1 ? 1 : 0;
  const cellReq = S.actions.length * genDirs().length;
  return { dirsReq, cellReq };
}

async function renderCharacter(el, id) {
  el.append(h("div", { class: "card" }, h("span", { class: "spinner" }), " 读取中…"));
  try {
    S = await loadState(id);
  } catch (err) {
    el.innerHTML = "";
    el.append(h("div", { class: "card err" }, `打不开：${err.message}`), h("a", { href: "#/character" }, "← 回到人物列表"));
    return;
  }
  el.innerHTML = "";
  S.picker = await servicePicker();

  const conceptCv = h("canvas", { class: "px checker" });
  const cvc = C.canvasFor([S.concept], 1);
  const pc = C.placeFrame(S.concept, cvc);
  drawScaled(conceptCv, pc.rgba, pc.w, pc.h, fitScale(pc.w, pc.h, 96, 96), { checker: false });

  const saveBtn = h("button", { class: "btn primary", onclick: async () => {
    try { saveBtn.disabled = true; const a = await saveAnimations(); toast(`已保存 ${a.animations.length} 段动画到素材「${a.name}」`, "ok"); }
    catch (err) { toast(`保存失败：${err.message}`, "err"); } finally { saveBtn.disabled = false; }
  } }, "保存到素材");
  const exportBtn = h("button", { class: "btn", onclick: async () => {
    try {
      const a = await saveAnimations();
      let mod;
      try { mod = await import("./export-dialog.js"); } catch { toast("导出窗口还没好", "err"); return; }
      mod.openExportDialog(a);
    } catch (err) { toast(`导出前保存失败：${err.message}`, "err"); }
  } }, "导出…");

  el.append(h("div", { class: "card char-head" },
    h("a", { href: "#/character", class: "btn ghost sm" }, "← 人物列表"),
    conceptCv,
    h("div", { class: "grow" }, h("b", {}, S.asset.name), h("div", { class: "muted" }, `定稿 ${S.concept.w}×${S.concept.by + 1} 像素，${S.palette.length} 种颜色`)),
    saveBtn, exportBtn));

  el.append(settingsCard(), actionsCard(), promptsCard());

  countEl = h("span", { class: "muted" });
  progressEl = h("span", { class: "char-progress" });
  el.append(h("div", { class: "card char-bar" },
    h("button", { class: "btn", onclick: generateDirections }, "生成方向"),
    h("button", { class: "btn primary", onclick: () => generateAll() }, "生成全部动画"),
    h("button", { class: "btn ghost", onclick: () => { if (confirm("把所有动画都重新生成一遍？会按格子数重新花钱。")) generateAll({ redo: true }); } }, "全部重做"),
    h("button", { class: "btn ghost danger", onclick: stopAll }, "停止"),
    countEl, h("span", { class: "grow" }), progressEl));

  dirsEl = h("div", { class: "char-dirs" });
  gridEl = h("div", { class: "char-grid" });
  el.append(h("div", { class: "card" }, h("h3", {}, "方向"), h("p", { class: "muted" }, "按定稿生成各个朝向，后面每个动作都拿对应朝向当参考。"), dirsEl));
  el.append(h("div", { class: "card" }, h("h3", {}, "动画"), h("p", { class: "muted" }, "每格是一个「动作 × 方向」，鼠标点格子打开逐帧查看和修改。"), gridEl));
  drawAll();
  startTicker();
}

function settingsCard() {
  const st = S.settings;
  const sel = (val, opts, on) => {
    const s = h("select", { class: "inp", onchange: e => { on(e.target.value); } }, opts.map(([v, t]) => h("option", { value: v }, t)));
    s.value = String(val);
    return s;
  };
  const changed = () => { drawAll(); scheduleSave(); };
  return h("div", { class: "card" },
    h("h3", {}, "设置"),
    S.picker.el,
    h("div", { class: "grid3", style: { marginTop: "10px" } },
      h("label", { class: "field" }, h("span", {}, "方向数"), sel(st.directions, [["4", "4 个（下 / 上 / 左 / 右）"], ["8", "8 个（加斜向）"], ["1", "1 个（只要侧面，横版用）"]], v => { st.directions = Number(v); changed(); })),
      h("label", { class: "field" }, h("span", {}, "出图尺寸"), sel(st.size, [["1536x1024", "1536×1024（横，放得下一排）"], ["1024x1024", "1024×1024"], ["auto", "让模型自己定"], ["", "不传尺寸"]], v => { st.size = v; changed(); })),
      h("label", { class: "field" }, h("span", {}, "背景（让模型画的底色）"), sel(st.bg, [["magenta", "品红（最好去）"], ["green", "绿幕"], ["white", "白"]], v => { st.bg = v; changed(); }))),
    h("div", { class: "row", style: { marginTop: "10px" } },
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: st.mirror, onchange: e => { st.mirror = e.target.checked; changed(); } }), "左右用镜像（只生成右边，左边翻过来，省钱）"),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: st.keepPalette, onchange: e => { st.keepPalette = e.target.checked; changed(); } }), "颜色跟定稿一致"),
      h("label", { class: "field", style: { maxWidth: "120px" } }, h("span", {}, "同时请求几个"), sel(st.parallel, [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]], v => { st.parallel = Number(v); changed(); }))),
    h("label", { class: "field", style: { marginTop: "10px" } }, h("span", {}, "给模型的补充说明（英文更好，会加在每个提示词后面）"),
      h("input", { class: "inp", value: st.note, placeholder: "例如：chibi proportions, 2-head-tall", onchange: e => { st.note = e.target.value; scheduleSave(); } })));
}

function actionsCard() {
  const body = h("tbody");
  const draw = () => {
    body.innerHTML = "";
    S.actions.forEach((a, i) => {
      const inp = (field, type = "text", w) => h("input", {
        class: "inp", type, value: a[field], style: w ? { width: w } : null,
        onchange: e => { a[field] = type === "number" ? Math.max(1, Math.round(+e.target.value || 1)) : e.target.value; if (field === "id") a.id = C.animId(a.id, "x").replace(/_x$/, ""); drawAll(); scheduleSave(); }
      });
      body.append(h("tr", {},
        h("td", {}, inp("name", "text", "90px")),
        h("td", {}, inp("id", "text", "90px")),
        h("td", {}, inp("frames", "number", "64px")),
        h("td", {}, inp("fps", "number", "64px")),
        h("td", {}, h("input", { type: "checkbox", checked: a.loop, onchange: e => { a.loop = e.target.checked; scheduleSave(); } })),
        h("td", { class: "wide" }, inp("prompt")),
        h("td", {}, h("button", { class: "btn ghost sm danger", onclick: () => { if (confirm(`删掉动作「${a.name}」？`)) { S.actions.splice(i, 1); draw(); drawAll(); scheduleSave(); } } }, "删"))));
    });
  };
  draw();
  return h("div", { class: "card" },
    h("h3", {}, "动作"),
    h("table", { class: "char-actions" },
      h("thead", {}, h("tr", {}, ["名称", "英文名（文件名用）", "帧数", "帧/秒", "循环", "动作说明（英文，发给模型）", ""].map(t => h("th", {}, t)))),
      body),
    h("div", { class: "row", style: { marginTop: "8px" } },
      h("button", { class: "btn sm", onclick: () => { S.actions.push({ id: `act${S.actions.length + 1}`, name: "新动作", frames: 6, fps: 10, loop: false, prompt: "" }); draw(); drawAll(); scheduleSave(); } }, "+ 加动作"),
      h("button", { class: "btn ghost sm", onclick: () => { if (confirm("动作改回默认的 移动 / 攻击 / 死亡 / 待机？")) { S.actions = C.DEFAULT_ACTIONS.map(a => ({ ...a })); draw(); drawAll(); scheduleSave(); } } }, "用默认动作")));
}

function promptsCard() {
  const ta = (field, rows) => withValue(h("textarea", { class: "inp mono", rows, onchange: e => { S.prompts[field] = e.target.value; scheduleSave(); } }), S.prompts[field]);
  const dirTa = ta("directions", 4), stripTa = ta("strip", 5);
  const example = h("pre", { class: "char-example" });
  const showExample = () => {
    const a = S.actions[0];
    const d = genDirs()[0];
    example.textContent = `方向：\n${directionsPrompt()}\n\n${a ? `动画（${a.name} × ${C.DIRECTIONS[d].name}）：\n${stripPrompt(a, d)}` : ""}`;
  };
  return h("details", { class: "card" },
    h("summary", {}, h("b", {}, "提示词"), h("span", { class: "muted" }, "（发给模型的英文模板，{count} {action} {direction} {bg} {note} {list} 会自动填）")),
    h("label", { class: "field" }, h("span", {}, "生成方向"), dirTa),
    h("label", { class: "field", style: { marginTop: "8px" } }, h("span", {}, "生成一段动画"), stripTa),
    h("div", { class: "row", style: { marginTop: "8px" } },
      h("button", { class: "btn sm", onclick: showExample }, "看填好后的样子"),
      h("button", { class: "btn ghost sm", onclick: () => { S.prompts = { ...C.DEFAULT_PROMPTS }; dirTa.value = S.prompts.directions; stripTa.value = S.prompts.strip; scheduleSave(); } }, "用默认的")),
    example);
}

/** textarea / input: set the live value (h() only sets the attribute, which a textarea ignores) */
function withValue(el, v) { el.value = v ?? ""; return el; }

const STATUS = { idle: "还没生成", running: "生成中…", done: "", error: "失败" };

// running > failed (old frames, if any, stay visible) > has frames > not generated
function tileStatus(v, hasPicture) {
  if (v.status === "running") return "running";
  if (v.status === "error" && v.error) return "error";
  return hasPicture ? "done" : (v.status || "idle");
}

function tile({ title, canvas, status, error, warnings = [], tags = [], buttons = [], onclick, canvasHasPicture = false }) {
  return h("div", { class: `char-tile ${status || "idle"}`, onclick },
    h("div", { class: "char-pic checker" }, canvas),
    h("div", { class: "char-tile-title" }, title, ...tags.map(t => h("span", { class: "tag" }, t))),
    status !== "done" ? h("div", { class: `char-status ${status === "error" ? "err" : "muted"}` }, status === "running" ? h("span", { class: "spinner" }) : null, " ", status === "error" && canvasHasPicture ? "这次失败了（上面是之前的结果）" : STATUS[status || "idle"]) : null,
    error ? h("div", { class: "char-err err", title: error }, error) : null,
    warnings.length ? h("div", { class: "char-warn warn", title: warnings.join("\n") }, `⚠ ${warnings[0]}${warnings.length > 1 ? ` 等 ${warnings.length} 条` : ""}`) : null,
    buttons.length ? h("div", { class: "char-btns", onclick: e => e.stopPropagation() }, buttons) : null);
}

let previews = [];   // { canvas, frames, fps, loop, cv, scale }

function drawAll() {
  if (!S || !dirsEl) return;
  const { dirsReq, cellReq } = requestCount();
  if (countEl) countEl.textContent = `要发的请求：方向 ${dirsReq} 次 + 动画 ${cellReq} 次（${S.actions.length} 个动作 × ${genDirs().length} 个方向${S.settings.mirror && genDirs().length < dirSet().length ? "，镜像的不算" : ""}）`;
  const cv = sharedCanvas();
  const scale = fitScale(cv.w, cv.h, 120, 120);
  previews = [];
  // directions
  dirsEl.innerHTML = "";
  for (const d of dirSet()) {
    const v = S.dirs[d] || { status: "idle" };
    const c = h("canvas", { class: "px" });
    if (v.frame) { const p = C.placeFrame(v.frame, cv); drawScaled(c, p.rgba, p.w, p.h, scale, { checker: false }); }
    else { c.width = cv.w * scale; c.height = cv.h * scale; }
    const src = mirrorSource(d);
    dirsEl.append(tile({
      title: C.DIRECTIONS[d].name, canvas: c, status: tileStatus(v, Boolean(v.frame)), error: v.error, warnings: v.warnings,
      tags: [src ? "镜像" : null, v.fromConcept ? "用定稿" : null].filter(Boolean),
      buttons: v.frame ? [h("button", { class: "btn ghost sm", onclick: () => editDirection(d) }, "改")] : []
    }));
  }
  // animation grid
  gridEl.innerHTML = "";
  const dirs = dirSet();
  gridEl.style.gridTemplateColumns = `110px repeat(${dirs.length}, minmax(130px, 1fr))`;
  gridEl.append(h("div", { class: "char-gh" }), ...dirs.map(d => h("div", { class: "char-gh" }, C.DIRECTIONS[d].name, mirrorSource(d) ? h("span", { class: "tag" }, "镜像") : null)));
  for (const a of S.actions) {
    gridEl.append(h("div", { class: "char-rh" }, h("b", {}, a.name), h("div", { class: "muted" }, `${a.frames} 帧 · ${a.fps}/秒 · ${a.loop ? "循环" : "一次"}`)));
    for (const d of dirs) {
      const k = key(a.id, d);
      const v = S.cells[k] || { status: "idle" };
      const c = h("canvas", { class: "px" });
      c.width = cv.w * scale; c.height = cv.h * scale;
      if (v.frames?.length) previews.push({ canvas: c, frames: v.frames, a, cv, scale, last: -1 });
      const src = mirrorSource(d);
      gridEl.append(tile({
        title: v.frames?.length ? `${v.frames.length} 帧` : "",
        canvas: c, status: tileStatus(v, Boolean(v.frames?.length)), error: v.error, warnings: v.warnings,
        tags: src ? ["镜像"] : [], canvasHasPicture: Boolean(v.frames?.length),
        onclick: v.frames?.length ? () => openCell(a, d) : null,
        buttons: [h("button", { class: "btn ghost sm", disabled: v.status === "running", onclick: () => { if (ensurePicked()) generateCell(a, d); } }, src ? "重做（连同右边）" : (v.frames?.length ? "重做" : "生成"))]
      }));
    }
  }
}

function startTicker() {
  const t0 = performance.now();
  const step = now => {
    if (!S) return;
    const t = (now - t0) / 1000;
    for (const p of previews) {
      const n = p.frames.length;
      let i;
      if (p.a.loop) i = Math.floor(t * p.a.fps) % n;
      else { const cycle = n / p.a.fps + 0.8; i = Math.min(n - 1, Math.floor((t % cycle) * p.a.fps)); }
      if (i === p.last) continue;
      p.last = i;
      const pl = C.placeFrame(p.frames[i], p.cv);
      drawScaled(p.canvas, pl.rgba, pl.w, pl.h, p.scale, { checker: false });
    }
    ticker = requestAnimationFrame(step);
  };
  ticker = requestAnimationFrame(step);
}

async function editFrame(frame, title) {
  let mod;
  try { mod = await import("./editor.js"); } catch { toast("编辑器还没好", "err"); return null; }
  const cv = sharedCanvas();
  const p = C.placeFrame(frame, cv);
  const r = await mod.openEditor({ rgba: p.rgba, w: p.w, h: p.h, palette: S.palette, title });
  if (!r) return null;
  if (r.w === cv.w && r.h === cv.h) {
    // same canvas: keep its anchor (don't re-measure the body centre after hand edits)
    const f = C.frameFromRegion(r.rgba, r.w, r.h);
    if (!f) return null;
    let x0 = r.w, y0 = r.h;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.rgba[(y * r.w + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (y < y0) y0 = y; }
    return { ...f, ax: cv.cx - x0, by: cv.base - y0 };
  }
  return C.frameFromRegion(r.rgba, r.w, r.h);
}

async function editDirection(d) {
  const v = S.dirs[d];
  if (!v?.frame) return;
  const f = await editFrame(v.frame, `改方向：${C.DIRECTIONS[d].name}`);
  if (!f) return;
  v.frame = f;
  for (const m of dirSet()) if (mirrorSource(m) === d) S.dirs[m] = { ...S.dirs[m], frame: C.mirrorFrame(f) };
  drawAll(); scheduleSave();
}

// ─── one cell: frames ──────────────────────────────────────────────────────────

function openCell(a, d) {
  const k = key(a.id, d);
  const cell = S.cells[k];
  if (!cell?.frames?.length) return;
  const src = mirrorSource(d);
  const m = modal(`${a.name} × ${C.DIRECTIONS[d].name}${src ? "（镜像）" : ""}`, { wide: true, onClose: () => { clearInterval(play); drawAll(); scheduleSave(); } });
  const big = h("canvas", { class: "px checker" });
  const stripEl = h("div", { class: "char-frames" });
  let play = 0;

  const applyMirrorBack = () => {
    // a mirrored cell is edited through its source so both stay in step
    if (src) S.cells[key(a.id, src)] = { ...S.cells[key(a.id, src)], frames: cell.frames.map(C.mirrorFrame) };
    else deriveMirrors(a.id);
  };

  const drawFrames = () => {
    const cv = sharedCanvas();
    const sc = fitScale(cv.w, cv.h, 96, 96);
    stripEl.innerHTML = "";
    cell.frames.forEach((f, i) => {
      const c = h("canvas", { class: "px" });
      const p = C.placeFrame(f, cv);
      drawScaled(c, p.rgba, p.w, p.h, sc, { checker: false });
      const act = (fn) => () => { fn(); applyMirrorBack(); drawFrames(); scheduleSave(); };
      const nudge = (dx, dy) => act(() => { f.ax -= dx; f.by -= dy; });
      stripEl.append(h("div", { class: "char-frame checker" },
        h("div", { class: "muted" }, `#${i + 1}`), c,
        h("div", { class: "char-frame-btns" },
          h("button", { class: "btn ghost sm", title: "往前挪", disabled: i === 0, onclick: act(() => { [cell.frames[i - 1], cell.frames[i]] = [cell.frames[i], cell.frames[i - 1]]; }) }, "←"),
          h("button", { class: "btn ghost sm", title: "往后挪", disabled: i === cell.frames.length - 1, onclick: act(() => { [cell.frames[i + 1], cell.frames[i]] = [cell.frames[i], cell.frames[i + 1]]; }) }, "→"),
          h("button", { class: "btn ghost sm", title: "复制一帧", onclick: act(() => cell.frames.splice(i + 1, 0, C.cloneFrame(f))) }, "复制"),
          h("button", { class: "btn ghost sm danger", title: "删掉这一帧", disabled: cell.frames.length <= 1, onclick: act(() => cell.frames.splice(i, 1)) }, "删")),
        h("div", { class: "char-frame-btns" },
          h("button", { class: "btn ghost sm", title: "整帧左移 1 像素", onclick: nudge(-1, 0) }, "◀"),
          h("button", { class: "btn ghost sm", title: "整帧右移 1 像素", onclick: nudge(1, 0) }, "▶"),
          h("button", { class: "btn ghost sm", title: "整帧上移 1 像素", onclick: nudge(0, -1) }, "▲"),
          h("button", { class: "btn ghost sm", title: "整帧下移 1 像素", onclick: nudge(0, 1) }, "▼"),
          h("button", { class: "btn sm", onclick: async () => { const nf = await editFrame(f, `改第 ${i + 1} 帧`); if (nf) { cell.frames[i] = nf; applyMirrorBack(); drawFrames(); scheduleSave(); } } }, "改"))));
    });
  };

  const fpsInp = h("input", { class: "inp", type: "number", min: 1, max: 60, value: a.fps, style: { width: "70px" }, onchange: e => { a.fps = Math.max(1, +e.target.value || 1); restart(); scheduleSave(); } });
  const loopInp = h("input", { type: "checkbox", checked: a.loop, onchange: e => { a.loop = e.target.checked; scheduleSave(); } });
  const restart = () => {
    clearInterval(play);
    let i = 0;
    play = setInterval(() => {
      const cv = sharedCanvas();
      const n = cell.frames.length;
      if (!n) return;
      const hold = a.loop ? 0 : Math.max(1, Math.floor(a.fps * 0.8));   // one-shot: hold the last frame a moment
      const p = C.placeFrame(cell.frames[Math.min(i, n - 1)], cv);
      drawScaled(big, p.rgba, p.w, p.h, fitScale(cv.w, cv.h, 260, 260), { checker: false });
      i = (i + 1) % (n + hold);
    }, 1000 / a.fps);
  };

  const promptTa = withValue(h("textarea", { class: "inp mono", rows: 4 }), (src ? S.cells[key(a.id, src)]?.prompt : cell.prompt) || stripPrompt(a, src || d));
  const recountInp = h("input", { class: "inp", type: "number", min: 1, max: 32, value: cell.frames.length, style: { width: "70px" } });
  const rawFile = cell.rawFile;

  m.body.append(h("div", { class: "char-cell" },
    h("div", { class: "char-cell-left" },
      big,
      h("div", { class: "row" },
        h("label", { class: "field" }, h("span", {}, "帧/秒"), fpsInp),
        h("label", { class: "check" }, loopInp, "循环")),
      rawFile ? h("div", {}, h("div", { class: "muted" }, "模型给的原图："), h("a", { href: `/data/raw/${rawFile}`, target: "_blank" }, h("img", { src: `/data/raw/${rawFile}`, class: "char-raw" }))) : null,
      (cell.warnings || []).length ? h("div", { class: "warn" }, cell.warnings.map(w => h("div", {}, `⚠ ${w}`))) : null),
    h("div", { class: "char-cell-right" },
      h("div", { class: "muted" }, `逐帧（${src ? "这是右边翻过来的，改这里会同步改右边" : "改完自动保存"}）`),
      stripEl,
      h("div", { class: "section-title" }, "重新切原图（帧数不对时用，不花钱）"),
      h("div", { class: "row" },
        h("label", { class: "field", style: { maxWidth: "100px" } }, h("span", {}, "切成几帧"), recountInp),
        h("button", { class: "btn sm", disabled: !rawFile, onclick: async () => {
          try {
            const raw = await loadRgba(`/data/raw/${rawFile}`);
            const ref = S.dirs[src || d]?.frame || S.concept;
            const r = C.processStrip(raw.rgba, raw.w, raw.h, { count: Math.max(1, +recountInp.value || 1), ...procOpts(ref.by + 1) });
            const frames = src ? r.frames.map(C.mirrorFrame) : r.frames;
            cell.frames.splice(0, cell.frames.length, ...frames);
            cell.warnings = r.warnings;
            applyMirrorBack(); drawFrames(); scheduleSave();
            toast(`重新切成了 ${frames.length} 帧`, "ok");
          } catch (err) { toast(`重新切失败：${err.message}`, "err"); }
        } }, "重新切")),
      h("div", { class: "section-title" }, "这一格的提示词（改了点「按这个重做」才会用）"),
      promptTa,
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "btn", onclick: async () => {
          if (!ensurePicked()) return;
          m.close();
          await generateCell(a, d, { promptOverride: promptTa.value });
          const target = src ? key(a.id, src) : k;
          if (S?.cells[target]?.status === "done") { S.cells[target].prompt = promptTa.value; scheduleSave(); }
        } }, "按这个重做"),
        h("button", { class: "btn ghost", onclick: () => { promptTa.value = stripPrompt(a, src || d); } }, "用默认提示词")))));
  drawFrames();
  restart();
}
