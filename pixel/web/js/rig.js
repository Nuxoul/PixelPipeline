/**
 * 骨骼: the 2D skeleton editor (joints, poses, animation frames) of a character facing right.
 *   #/rig             pick a character
 *   #/rig/<assetId>   edit its skeleton (?act=<action>: open that action)
 * Data format: shared/rig-spec.md; API: lib/rig-routes.mjs. Everything is drawn with shared/rig.js, the engine the
 * server bakes with, so the picture here is the picture that gets baked.
 *
 * S.doc is the edited document (plain JSON, undo = snapshots of it):
 *   { body, parts: [{ id, parent, pivot, at, z }], grip, weaponZ, weapon, anims: { <action>: { template, fps, loop, frames } } }
 *   body: what kind of body it is (shared/bodies.js). What parts there are, how it is cut and how it moves: always ask K().
 *   frames: null = untouched, made from the template on the fly (so it follows moved joints and another weapon).
 *   An action with frames of its own has `v`: the template version it was made from (kind.templateVersion). In rig.json every
 *   action has `v` and `own` (changed by hand); older files have neither, see loadAnim().
 * A skeleton cut from the standing picture has `slice` + `z` instead of parts + grip:
 *   slice: { joints (kind.joints), labels: one letter per pixel of the standing picture, "A" = empty, "B" = kind.parts[0]… }
 *   z: { <part>: drawing order }. Its parts and grip are made from that on the fly: always read partList() / gripNow().
 * anims.<action>.template: one of the kind's own ("walk" …), or a script of the motion library ("preset:…", "mine:…"): rig-motions.js (MOT here).
 * sides: { <foot>: key }, only when there are some: pictures of forward feet that are his own. Everything about feet is in rig-feet.js (FT here).
 * anims.<action>.fx: effects fired from its frames (only when there are some). Everything about them is in rig-fx.js (FXT here).
 */
import { h, api, toast, navigate, modal, getPresets, CLIENT, sleep } from "./util.js";
import { loadRgba, rgbaToCanvas, rgbaToDataUrl, fileToDataUrl } from "./imageio.js";
import { servicePicker } from "./widgets.js";
import { icon } from "./icons.js";
import * as R from "/shared/rig.js";
import * as C from "/shared/character.js";
import * as HD from "/shared/hands.js";
import { PART_SPEC } from "/shared/parts.js";
import { KINDS, kindOf, guessKind } from "/shared/bodies.js";
import { createFx } from "./rig-fx.js";
import { createMotions, isScript } from "./rig-motions.js";
import { createFollow } from "./rig-follow.js";
import { createClear } from "./rig-clear.js";
import { createFeet } from "./rig-feet.js";
import { isThing, nearThing, withWeapon } from "/shared/held.js";
import { mountWorkspace } from "./workspace.js";
import { createSave } from "./rig-save.js";
import { createOwn } from "./rig-own.js";
import { createActs } from "./rig-acts.js";
import { createFrames } from "./rig-frames.js";
import { createWeapon } from "./rig-weapon.js";

const VIEW_LS = "pp.rig.view", WEAPON_LS = "pp.character.weapon";
/** below this a cut sheet doesn't look like the character any more (the server refuses such a sheet) */
const BAD_MATCH = 0.5;
const MAX_UNDO = 100, MAX_ZOOM = 40;
const COLORS = { near: "#ffb454", far: "#6fb1ff", mid: "#7ee2a8", sel: "#ffe45c", grip: "#ff6fae", ground: "#4ad0a0" };

let S = null;      // state of the open skeleton
let U = null;      // its page elements
let token = 0;     // a newer render() makes older async work stop

const clone = v => JSON.parse(JSON.stringify(v));
/** the kind of body it is now */
const K = () => kindOf(S.doc || S.data.rig);
/** the joint a part turns around (the grip is the hand) */
const jointOf = id => (id === "grip" ? K().gripJoint : K().jointOf[id]);
/** (two things in his hands: which one is said) */
const partName = id => (id === "weapon" ? "武器" : id === "grip" ? "握点" : id === "held" && S?.rig?.parts.some(p => p.id === "held_front") ? "远侧手里的东西" : K().info.get(id)?.name || PART_SPEC[id]?.name || id);
const jointName = id => { const at = K().joints.find(j => j.part === id)?.at || "关节"; return typeof at === "function" ? at(q => partList().some(p => p.id === q)) : at; };
const round = (v, k = 1) => Math.round(v * k) / k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pct = v => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : "—");
const sideColor = id => (/_front/.test(id) ? COLORS.near : /_back/.test(id) ? COLORS.far : COLORS.mid);

// ─── page life ─────────────────────────────────────────────────────────────────

export async function render(el, { arg, query = {} }) {
  leave();
  // (the list of characters is in the library)
  if (!arg) { location.replace("#/library?kind=character"); return; }
  return renderRig(el, arg, query);
}

export function leave() {
  token++;
  closeEditor();
  S = null;
}

/** Remove every listener and timer of the editor. */
function closeEditor() {
  if (!U) return;
  FXT.close();
  ACT.close();
  MOT.close();
  FOL.close();
  SAVE.close();
  document.removeEventListener("keydown", onKey);
  window.removeEventListener("beforeunload", onBeforeUnload);
  U.ro.disconnect();
  U.themes.disconnect();
  cancelAnimationFrame(U.raf);
  cancelAnimationFrame(U.playRaf);
  cancelAnimationFrame(U.prevRaf);
  U = null;
}

/** the router asks before another page opens: false = stay for now, go() leaves later. He is only asked when it can't be saved */
export function mayLeave(go) {
  if (!S?.doc || (!dirty() && !S.saving && !S.live)) return true;
  const s = S;
  SAVE.flush().then(async ok => {
    if (S !== s) return;
    if (!ok) {
      const v = await ask(FOL.asking() ? "还没选用哪边的" : "改动还没存上", [FOL.asking() ? "这个人物在别处也改过，上面那一条还等着你选。" : "工作台没有回应，改动还在这个窗口里。", "现在离开也不会丢：改动先留在这台电脑上，下次打开这个人物再放回来。"],
        [{ label: "留在这里", value: null }, { label: "不要这些改动，离开", value: "drop", cls: "danger" }, { label: "先离开", value: "go", cls: "primary" }]);
      if (!v || S !== s) return;
      if (v === "go" && SAVE.closing()) { toast("改动太大，留不住。等工作台有回应了再离开", "err"); return; }
      if (v === "drop") SAVE.drop(s.id);
      s.saved = docKey();
    }
    go();
  });
  return false;
}

/** for restart.js, before it loads the page again: what would be lost */
export function unsaved() {
  if (!S) return null;
  if (S.busy || S.saving) return { what: "骨骼页正在处理" };
  if (S.live || S.drag) return { what: "你正在画" };
  if (S.doc && dirty()) return { what: "骨骼有改动还没保存", save: () => SAVE.flush() };
  const ai = S.motionAi;
  return ai?.state === "work" ? { what: "AI 正在做动作" } : ai?.state === "done" && !ai.key ? { what: "AI 做好的动作还没存" } : null;
}
/** the same action, frame and tool again */
export const bookmark = () => (S?.doc ? `#/rig/${S.id}?act=${encodeURIComponent(S.act)}&mode=${S.mode}&frame=${S.frame}` : null);

function onBeforeUnload(e) {
  if (!S || !SAVE.closing()) return;
  e.preventDefault();
  e.returnValue = "";
}

/** A question in a dialog → the chosen button's value (null = closed). */
function ask(title, lines, buttons) {
  return new Promise(resolve => {
    let value = null;
    const m = modal(title, { onClose: () => resolve(value) });
    m.body.append(
      h("div", { class: "stack-sm rig-ask" }, lines.map(l => (l instanceof Node ? l : h("div", {}, l)))),
      h("div", { class: "modal-foot" }, h("span", { class: "grow" }),
        buttons.map(b => h("button", { class: `btn ${b.cls || ""}`, onclick: () => { value = b.value; m.close(); } }, b.label))));
  });
}

/** POST (or PUT) that also gives the body of a failed request (a paid picture that could not be cut still has its file name) */
async function post(path, body, method = "POST") {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json", "X-PP-Client": CLIENT }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  return r.ok && data.ok !== false ? data : { ...data, ok: false, error: data.error || `HTTP ${r.status}` };
}

// ─── open one ──────────────────────────────────────────────────────────────────

async function renderRig(el, id, { act, mode, frame }) {
  const my = token;
  el.append(h("div", { class: "card row center" }, h("span", { class: "spinner" }), " 读取骨骼中…"));
  try {
    let [data, { asset, work }] = await Promise.all([api(`/api/rig/${id}`), api(`/api/character/${id}/work`)]);
    if (my !== token) return;
    // a picture that isn't that any more (an AI is cutting in this moment): everything is read again
    for (let n = 0; ; n++) try {
      await picturesOf(data);
      if (my !== token) return;
      S = { id, asset, work, el, data, weapons: new Map(), keep: act ? { act, ...(["slice", "joints", "pose"].includes(mode) ? { mode } : {}), frame: Math.max(0, parseInt(frame, 10) || 0) } : null };
      await show();
      break;
    } catch (err) {
      if (my !== token) return;
      if (n >= 60 || err.message !== "图片打不开") throw err;
      if (n === 3) el.replaceChildren(h("div", { class: "card row center" }, h("span", { class: "spinner" }), " AI 正在改这个人物的骨骼，好了会自动打开"));
      await sleep(300);
      data = await api(`/api/rig/${id}`);
      if (my !== token) return;
    }
  } catch (err) {
    if (my !== token) return;
    console.error(err);
    el.replaceChildren(h("div", { class: "card stack" },
      h("div", { class: "callout err" }, icon("warn", 15), `打不开：${err.message}`),
      h("div", {}, h("a", { href: "#/library?kind=character", class: "btn sm" }, icon("arrowLeft", 13), "回到素材"))));
  }
}

/** all pictures of a skeleton at once (the browser keeps them: loadDoc has them at once) */
const picturesOf = data => Promise.all([data.stand?.url, ...(data.rig?.parts || []).flatMap(p => [p.url, p.side?.url]), data.weapons.find(w => w.id === data.rig?.weapon)?.url].filter(Boolean).map(u => loadRgba(u)));

/** S.data (the GET answer) → the right screen */
async function show() {
  const my = token;
  if (!S.data.stand || !S.data.rig) return showStart();
  if (S.data.slice) await kindOf(S.data.rig).ready();
  if (my !== token) return;
  await cutAgain();
  if (my !== token) return;
  await loadDoc();
  if (my !== token) return;
  S.frame = clamp(S.frame, 0, frameCount() - 1);
  showEditor();
}

/**
 * The picture was cut, but the page never got as far as saving (an older version could not show figures in long robes): nothing
 * of his is in it, so when the program cuts better now, that is used. After the first save the cut is his and stays.
 */
async function cutAgain() {
  const s = S, my = token, { rig, slice, stand } = s.data, kind = kindOf(rig);
  if (!slice || !rig.slice || slice.own || Object.keys(rig.anims || {}).length) return;   // (own: somebody painted or moved something in it, an AI for example)
  if (slice.own === false && (slice.v || 1) >= kind.cutVersion()) return;   // (cut by the program as it is now)
  try {
    const img = await loadRgba(stand.url), f = C.frameFromRegion(img.rgba, img.w, img.h), J = kind.guessJoints(f), now = kind.guessLabels(f, J), had = labelsFrom(slice.labels);
    if (my !== token || (had.length === now.length && had.every((v, i) => v === now[i]))) return;
    const r = await post(`/api/rig/${s.id}/slice`, {});
    if (my !== token || !r.ok) return;
    s.data = r;
    toast("这个人物的部件是以前的版本切的，还没用过，已经照新的办法重新切好了", "ok");
  } catch (err) { console.error(err); }   // the old cut can be opened too
}

/** the character's bar over everything (workspace.js): the same on the start page and in the editor */
function mountBar(flush) {
  const s = S;
  s.bar = mountWorkspace(s.el, { asset: s.asset, tab: "rig", act: () => S?.act || null, flush, changed: a => { if (S === s) s.asset = { ...s.asset, ...a }; } });
}

const conceptUrl = () => {
  const a = S.asset, v = a.versions.find(x => x.v === a.current) || a.versions.at(-1);
  return `/data/library/${a.id}/${v.file}?v=${encodeURIComponent(a.updatedAt || "")}`;
};

/** the standing picture facing right, or his design as long as there is none */
const startUrl = () => S.data.stand?.url || conceptUrl();

/**
 * No skeleton yet: the picture, what kind of body it is, one button. The kind is only a guess from the outline and the colours, so when the program isn't sure it says so.
 * A skeleton needs a picture that faces right. His design usually does; kinds that are drawn from the front (four directions, top-down) don't, so there the AI's picture comes first.
 */
async function showStart() {
  const s = S, my = token;
  if (!s.guess) {
    const [g, presets] = await Promise.all([loadRgba(startUrl()).then(img => guessKind(C.frameFromRegion(img.rgba, img.w, img.h))).catch(err => { console.error(err); return { id: "human", sure: false, why: "" }; }), getPresets().catch(() => ({ kinds: [] }))]);
    if (S !== s || my !== token) return;
    const k = presets.kinds.find(x => x.id === s.asset.kind);
    s.guess = g; s.pick = g.id; s.front = !s.data.stand && (k?.directions > 1 || ["front", "three_quarter", "top", "isometric"].includes(k?.view));
  }
  const kind = kindOf({ body: s.pick }), g = s.guess, person = kind.id === "human", has = Boolean(s.data.stand);
  const seg = segmented(KINDS.map(k => [k.id, k.name, k.about]), () => s.pick, id => { s.pick = id; showStart(); }, "kind");
  const why = kind.id !== g.id ? `你选的。程序本来${g.sure ? "看着像" : "拿不准，先当成"}「${kindOf({ body: g.id }).name}」。`
    : g.sure ? `程序看着是「${kind.name}」${person ? "" : `：${g.why}`}。不对就点一下改。` : `程序拿不准${g.why ? `（${g.why}）` : ""}，先当成「${kind.name}」。不对就点一下改。`;
  const cut = h("button", { class: `btn lg ${s.front ? "" : "primary"}`, "data-act": "slice", onclick: async () => { if (await ensureStand()) await sliceFromStand(); } }, icon("crop", 15), s.front ? "它就是朝右站着的，直接切" : "从定稿图切部件（不花钱）");
  const draw = has ? null : h("button", { class: `btn ${s.front ? "lg primary" : ""}`, "data-act": "draw-right", title: "在「总览与动作」里照着定稿画一张朝右站着的，脚也朝前", onclick: () => navigate(`#/character/${s.id}?ai=1`) }, icon("sparkle", 14), s.front ? "让 AI 画一张朝右的图" : "定稿不是朝右的？让 AI 画朝右的图");
  S.el.replaceChildren(h("div", { class: "rig-start-page" }, h("div", { class: "card rig-start", "data-screen": has ? "no-rig" : "no-stand" },
    h("div", { class: "rig-start-pic checker" }, h("img", { class: "px", src: startUrl() })),
    h("div", { class: "stack grow" },
      h("h3", {}, `把「${s.asset.name}」拆成部件，装上骨骼`),
      h("div", { class: "text-2" }, `程序直接把左边这张图切成${kind.pieces}${person ? "，再装上关节" : ""}。用的就是图上原来的像素，站着的时候和原图一模一样。切完直接摆姿势；有拿不准的地方，「分部件」上会有黄点。`),
      s.front ? h("div", { class: "callout warn", "data-notice": "front" }, icon("warn", 15), h("span", {}, "骨骼要一张朝右站着的图，这一类人物的定稿一般是正面的。正面的图切出来，走路、挥砍都会不对。")) : null,
      h("div", { class: "rig-kind-pick", "data-guess": g.id, "data-sure": String(g.sure) }, h("b", {}, "体型"), seg.el, h("span", { class: `small ${g.sure || kind.id !== g.id ? "muted" : "warn-text"}` }, why)),
      person ? h("div", { class: "muted small", "data-note": "kinds" }, `不是人也行：${KINDS.slice(1).map(k => `${k.name}（${k.about}）`).join("、")}。`) : null,
      h("div", { class: "row center rig-start-go" }, s.front ? [draw, cut] : [cut, draw]),
      S.failed ? failedBox() : null, S.restore ||= CLR.restoreBox(S.id, S.asset.name),
      person ? otherWays(() => {}) : null))));
  mountBar(async () => true);
}

/** his design faces right: it becomes the standing picture → is there one now */
async function ensureStand() {
  const s = S;
  if (s.data.stand) return true;
  const done = busy("正在准备…");
  try {
    const img = await loadRgba(conceptUrl()), f = C.frameFromRegion(img.rgba, img.w, img.h), cv = C.canvasFor([f]), p = C.placeFrame(f, cv);
    const { work } = await api(`/api/character/${s.id}/work?again`);   // (again: only read, not opened)
    if (S !== s) return false;
    // (everything else of that page goes back as it came)
    await api(`/api/character/${s.id}/work`, { method: "PUT", body: { settings: work.settings, actions: work.actions, prompts: work.prompts, cells: work.cells || {}, directions: { ...(work.directions || {}), right: { png: rgbaToDataUrl(p.rgba, p.w, p.h), status: "done", mirrored: false, warnings: [], cx: cv.cx, base: cv.base } } } });
    const [data, now] = await Promise.all([api(`/api/rig/${s.id}`), api(`/api/character/${s.id}/work?again`)]);
    if (S !== s) return false;
    s.data = data; s.work = now.work;
    return Boolean(data.stand);
  } catch (err) { toast(`没弄成：${err.message}`, "err"); return false; } finally { done(); }
}

/** the AI sheet and a sheet from disk: second choice */
const otherWays = close => h("details", { class: "rig-other", "data-act": "other-ways" },
  h("summary", {}, icon("chevronDown", 12), "其他办法（AI 部件图）"),
  h("div", { class: "stack-sm rig-other-body" },
    h("div", { class: "callout warn" }, icon("warn", 14), "AI 经常把部件画错：脸没了、颜色变了、一格里画了整条腿。画得太不像的时候，程序不会用它，但图的钱已经花了。"),
    sheetChoices(close)));

const failedBox = () => h("div", { class: "callout err" }, icon("warn", 15),
  S.failed.rejected ? h("div", {}, `上一张部件图和原图只有 ${pct(S.failed.match)} 像，没有用它。`, S.failed.raw ? h("a", { href: `/data/raw/${S.failed.raw}`, target: "_blank" }, "看那张图") : null)
  : h("div", {}, `上一张部件图没切出来：${S.failed.error}`, S.failed.raw ? [" ", h("a", { href: `/data/raw/${S.failed.raw}`, target: "_blank" }, "看 AI 画的原图"), "（图已经留着，没有白画）"] : null));

// ─── parts sheet (AI picture → parts) ──────────────────────────────────────────

/** the two ways to get parts: one paid request, or cutting a sheet again for free. close = closes the dialog around it */
function sheetChoices(close) {
  const pickBox = h("div", {}, h("span", { class: "spinner" }));
  let picker = null;
  servicePicker().then(p => { picker = p; pickBox.replaceChildren(p.el); }).catch(err => pickBox.replaceChildren(h("span", { class: "err" }, err.message)));
  const aiBtn = h("button", { class: "btn", "data-act": "sheet", onclick: async () => {
    const p = picker?.get();
    if (!p) { toast("先选 AI 服务和模型（没有就去「设置」里加）", "err"); return; }
    if (await aiSheet(p)) close();
  } }, icon("sparkle", 14), "让 AI 画部件图");
  const file = h("input", { type: "file", accept: "image/png", style: { display: "none" }, "data-act": "sheet-file" });
  file.addEventListener("change", async () => {
    const f = file.files[0];
    file.value = "";
    if (f && await recut({ png: await fileToDataUrl(f) })) close();
  });
  const raw = S.failed?.raw || S.data.rig?.sheet?.raw;
  return h("div", { class: "rig-choices" },
    h("div", { class: "rig-choice" },
      h("b", {}, "让 AI 画部件图"),
      h("div", { class: "muted small" }, "会发 1 次出图请求，要花一张图的钱，大约等一两分钟。"),
      pickBox, h("div", {}, aiBtn)),
    h("div", { class: "rig-choice" },
      h("b", {}, "用已有的部件图重新切"),
      h("div", { class: "muted small" }, raw ? "部件图已经有了，再切一遍不花钱。朝右的图改过以后可以用它。" : "以前画过部件图的话，选那张图就行，不花钱。"),
      raw ? h("a", { href: `/data/raw/${raw}`, target: "_blank", class: "rig-sheet-pic checker", title: "点开看大图" }, h("img", { src: `/data/raw/${raw}` })) : null,
      h("div", { class: "row center" },
        raw ? h("button", { class: "btn", "data-act": "recut", onclick: async () => { if (await recut({ raw })) close(); } }, icon("crop", 14), "重新切这张") : null,
        h("button", { class: raw ? "btn ghost" : "btn", "data-act": "pick-sheet", onclick: () => file.click() }, icon("upload", 14), raw ? "换一张部件图…" : "选一张部件图…"), file)));
}

/** what gets lost when the parts are replaced; asks, saves first when wanted → true = go on */
async function mayReplaceRig(title, extra = [], okLabel = "重新切") {
  if (S.doc && !(await SAVE.flush())) { toast("改动还没存上，先等它存好", "err"); return false; }
  if (!S) return false;
  const lines = [...extra], edited = S.doc ? S.data.actions.filter(a => S.doc.anims[a.id]?.frames) : [];
  if (S.doc) lines.push(`现在的部件、关节位置、前后顺序都会换成新切出来的，调过的关节要重新调${S.doc.slice || S.standChanged ? "，在站立图上涂过的也没有了" : ""}。`);
  if (edited.length) lines.push(`你摆过的动作（${edited.map(a => a.name).join("、")}）会留着，但关节变了，样子可能要再修一下。`);
  if (!lines.length) return true;
  return (await ask(title, lines, [{ label: "取消", value: null }, { label: okLabel, value: "go", cls: "primary" }])) === "go" && Boolean(S);
}

async function aiSheet(p) {
  if (S.busy || !(await ensureStand())) return false;
  if (!(await mayReplaceRig("让 AI 画部件图？", [h("div", {}, "会用「", h("b", {}, p.serviceName), "」的 ", h("b", {}, p.model), " 发 ", h("b", {}, "1 次付费出图请求"), "。")], "开始画"))) return false;
  return replaceRig("AI 正在画部件图，一般一两分钟，别关网页", `/api/rig/${S.id}/sheet`, { serviceId: p.serviceId, model: p.model });
}

async function recut(body) {
  if (S.busy || !(await ensureStand()) || !(await mayReplaceRig("重新切部件图？"))) return false;
  return replaceRig("正在切部件图…", `/api/rig/${S.id}/recut`, body);
}

/** the skeleton was cut from an AI sheet that doesn't look like the character (data = a GET answer) */
const matchOf = data => (data.rig && !data.slice ? data.rig.sheet?.report?.match : null);
const badMatch = data => { const m = matchOf(data); return Number.isFinite(m) && m < BAD_MATCH; };

/** cut the standing picture (free). A click on it is the yes: it only asks when something he made could get lost */
async function sliceFromStand() {
  if (S.busy) return false;
  if (S.doc && !badMatch(S.data) && !(await mayReplaceRig("改用站立图切部件？", ["新的部件直接从站立图上切下来，站着的时候和原图一模一样。不花钱。"], "开始切"))) return false;
  return replaceRig("正在切站立图…", `/api/rig/${S.id}/slice`, S.doc ? {} : { body: S.pick }, "slice");
}

// ─── the kind of body ──────────────────────────────────────────────────────────

/** what of his is in the cut: { painted, moved } (an automatic one he never touched: nothing, also when the program cuts differently now) */
function hisCut() {
  const kind = K(), f = S.stand, sl = S.doc.slice, found = kind.guessJoints(f), moved = !sameJoints(found, sl.joints);
  const auto = packLabels(kind.guessLabels(f, found)), own = moved ? packLabels(kind.guessLabels(f, sl.joints)) : auto;
  return { found, auto, own, moved, painted: sl.labels !== auto && sl.labels !== own };
}

/** 体型: cut as another kind and moved like one. Asks when something of his gets lost; Ctrl+Z brings everything back */
async function changeBody(id) {
  const s = S, to = kindOf({ body: id }), back = () => { if (S === s) syncTop(); };
  if (to === K() || s.busy || s.saving) return back();
  if (s.live) endLive();
  const edited = s.data.actions.filter(a => s.doc.anims[a.id]?.frames), drop = edited.length ? `你摆过的动作（${edited.map(a => a.name).join("、")}）是给「${K().name}」摆的，换了体型用不上，会换成「${to.name}」的模板。` : null;
  // parts from an AI sheet aren't on the standing picture: that has to be cut first, on the server
  if (!s.doc.slice) {
    const v = await ask(`体型换成「${to.name}」？`, ["要照站立图重新切一遍部件（不花钱），现在这套部件和关节就不用了。", drop, "换了以后不能按 Ctrl+Z 回来。"].filter(Boolean), [{ label: "取消", value: null }, { label: "换掉，重新切", value: "go", cls: "danger" }]);
    if (v !== "go" || S !== s) return back();
    return replaceRig("正在切站立图…", `/api/rig/${s.id}/slice`, { body: to.id }, "slice");
  }
  const touched = s.data.slice?.own !== false || sliceKey() !== s.savedSlice ? hisCut() : { painted: false, moved: false };
  if (drop || touched.painted || touched.moved) {
    const v = await ask(`体型换成「${to.name}」？`, [
      `部件会按「${to.name}」重新分一遍。`,
      touched.painted || touched.moved ? `你${[touched.painted ? "涂过的地方" : "", touched.moved ? "挪过的关节" : ""].filter(Boolean).join("、")}就没有了。` : null,
      drop, h("div", { class: "muted small" }, "后悔了按 Ctrl+Z 就全都回来（离开这一页之前都行）。")
    ].filter(Boolean), [{ label: "取消", value: null }, { label: "换掉", value: "go", cls: "primary" }]);
    if (v !== "go" || S !== s) return back();
  }
  try {
    await to.ready();
    if (S !== s) return;
    const joints = to.guessJoints(s.stand), labels = packLabels(to.guessLabels(s.stand, joints)), counts = Object.fromEntries(Object.keys(s.doc.anims).map(k => [k, framesOf(k).length]));
    to.rigFromLabels(s.stand, unpackLabels(labels), joints);   // (if that fails nothing has changed yet)
    setPlaying(false);
    edit(d => {
      d.body = to.id;
      d.slice = { joints, labels, pics: to.pics };
      d.z = {};
      d.weaponZ = cutNow().rig.weaponZ ?? R.DEFAULT_WEAPON_Z;
      if (!to.hands) d.weapon = null;
      for (const [k, { v: _, sv: _s, ...a }] of Object.entries(d.anims)) { const tpl = templateFor(k, a.template), t = tpl && animFor(rigNow(), tpl, {}); d.anims[k] = { ...a, template: tpl, frames: null, ...(t ? { fps: t.fps, loop: t.loop } : {}) }; FXT.framesChanged(k, { count: framesOf(k).length }, counts[k]); }
    });
    fitAfterKind();
    FXT.lostNote();
    toast(`按「${to.name}」重新分好了。不满意按 Ctrl+Z 就回到原来的`, "ok");
  } catch (err) { console.error(err); toast(`换不了体型：${err.message}`, "err"); back(); }
}
/** a motion of the library is for one kind of body: on another one its own template for such an action */
const templateFor = (act, tpl) => (!isScript(tpl) || MOT.fits(tpl, S.doc.body) ? tpl : S.data.actions.find(a => a.id === act)?.template || { move: "walk", attack: "swing", idle: "idle", death: "death" }[MOT.groupOf(act)] || null);
const fitAfterKind = () => { S.view.auto = true; fitIfAuto(); requestDraw(); };

/** the AI's sheet was too different from the character, so the server didn't use it */
function showRejected(r) {
  const m = modal("这张部件图不像，没有用它"), had = Boolean(S.doc);
  m.body.append(h("div", { class: "stack", "data-screen": "rejected" },
    h("div", { class: "rig-reject" },
      h("figure", {}, h("img", { class: "px checker", src: S.data.stand.url }), h("figcaption", {}, "你的人物")),
      r.raw ? h("figure", { class: "wide" }, h("a", { href: `/data/raw/${r.raw}`, target: "_blank", title: "点开看大图" }, h("img", { class: "checker", src: `/data/raw/${r.raw}` })), h("figcaption", {}, "这次的部件图")) : null),
    h("div", {}, "拼起来和站立图只有 ", h("b", { class: "err" }, pct(r.report?.match)), ` 像，装上去会不成样子。${had ? "现在用的骨骼没有动。" : "所以没有用它来做骨骼。"}`),
    h("div", { class: "text-2" }, S.doc?.slice ? "现在这套就是从站立图切的，和原图一模一样。哪块分错了，到「分部件」里涂一下就行。" : "建议直接从站立图切：用的是原图的像素，不会走样，也不花钱。")),
  h("div", { class: "modal-foot" }, h("span", { class: "grow" }),
    h("button", { class: "btn", onclick: () => m.close() }, had ? "留着现在的骨骼" : "先不切"),
    S.doc?.slice ? null : h("button", { class: "btn primary", "data-act": "slice", onclick: () => { m.close(); sliceFromStand(); } }, icon("crop", 14), "从站立图切部件")));
}

async function replaceRig(text, path, body, mode = "joints") {
  const s = S, my = token, first = !s.doc, done = busy(text);
  try {
    const r = await post(path, s.doc ? (s.rev ? { ...body, base: s.rev } : body) : { ...body, base: s.data.rev ?? null });   // (none here: one made in another window meanwhile isn't overwritten)
    if (!r.ok) {
      if (r.changed && !r.raw && !s.doc && S === s) { done(); toast("这个人物在别处刚做了骨骼，换成那一套了", "ok"); reopen(s.id); return false; }
      if (r.raw) s.failed = { error: r.error, raw: r.raw };
      if (S === s && !s.doc) showStart();
      toast(`没做成：${r.error}${s.doc ? "（原来的骨骼没动）" : ""}`, "err");
      return false;
    }
    if (S !== s || my !== token) { toast("部件图做好了，回到骨骼页就能看到", "ok"); return true; }
    if (r.rejected) {
      s.failed = { raw: r.raw, rejected: true, match: r.report?.match };
      if (!s.doc) showStart();
      showRejected(r);
      return true;
    }
    s.failed = null;
    s.data = r;
    // animations nobody changed are made again from the template for the new joints
    const untouched = s.doc ? Object.keys(s.doc.anims).filter(k => !s.doc.anims[k].frames) : [];
    s.keep = { act: s.act, mode: mode === "slice" && !s.doc ? "pose" : mode, untouched };
    closeEditor();
    await show();
    if (S !== s || !s.doc) return true;
    s.busy = false;
    // the first one was his click: what he sees now (its actions, too) is on the disk right away
    if (first) await save(); else if (untouched.length) await SAVE.flush();
    if (mode === "slice") toast(s.mode === "pose" ? (unsureNow().length ? "切好了，可以摆姿势了。「分部件」上有黄点：有几处拿不准，点进去看一眼" : "切好了，可以直接摆姿势了") : "切好了。右边动起来看一看，哪块跟错了就选对部件涂一下", "ok");
    else showReport(r.report);
    return true;
  } catch (err) {
    toast(`没做成：${err.message}`, "err");
    return false;
  } finally { done(); }
}

/** a cover over the page while something runs; returns the function that takes it away */
function busy(text) {
  S.busy = true;
  const s = S, t0 = Date.now(), sec = h("span", { class: "mono" }, "0 秒");
  const cover = h("div", { class: "rig-busy" }, h("div", { class: "card row center" }, h("span", { class: "spinner" }), h("span", {}, text), sec));
  document.body.append(cover);
  const timer = setInterval(() => { sec.textContent = `${Math.round((Date.now() - t0) / 1000)} 秒`; if (S !== s) { clearInterval(timer); cover.remove(); } }, 500);
  return () => { s.busy = false; clearInterval(timer); cover.remove(); };
}

function reportBox(rep) {
  if (!rep) return null;
  const good = rep.match >= 0.75, w = rep.warnings || [];
  return h("div", { class: "stack-sm" },
    h("div", { class: "row center" },
      h("span", { class: `tag ${good ? "ok" : "accent"}` }, `拼起来和站立图有 ${pct(rep.match)} 一样`),
      Number.isFinite(rep.parts) ? h("span", { class: "tag" }, `${rep.parts} 个部件`) : null),
    w.length
      ? h("div", { class: "callout warn" }, icon("warn", 14), h("div", {}, h("div", {}, "切的时候发现这些，看一眼对不对："), h("ul", { class: "rig-warnings" }, w.map(t => h("li", {}, t)))))
      : h("div", { class: "muted small" }, "没有发现问题。"));
}

function showReport(rep) {
  const m = modal("部件切好了");
  m.body.append(reportBox(rep) || h("div", {}, "好了。"),
    h("div", { class: "muted small", style: { marginTop: "10px" } }, "接下来在「调关节」里看看关节点对不对：拖圆点改位置，用「转一下试试」看转起来自不自然。然后到「摆姿势」做动画。"),
    h("div", { class: "modal-foot" }, h("span", { class: "grow" }), h("button", { class: "btn primary", onclick: () => m.close() }, "去调关节")));
}

function openSheetDialog() {
  const m = modal("换一套部件", { wide: true }), cut = Boolean(S.doc.slice);
  m.body.append(h("div", { class: "stack" },
    h("div", { class: "rig-choice" },
      h("b", {}, cut ? "现在这套是从站立图切的" : "从站立图切部件"),
      h("div", { class: "muted small" }, cut ? "哪块分错了，到「分部件」里涂一下就行；想从头来，那里有「重新自动分」。" : "用的就是站立图上原来的像素，站着的时候和原图一模一样，不花钱。"),
      h("div", {}, cut
        ? h("button", { class: "btn primary", "data-act": "to-slice", onclick: () => { m.close(); setMode("slice"); } }, icon("brush", 14), "去分部件")
        : h("button", { class: "btn primary", "data-act": "slice", onclick: async () => { if (await sliceFromStand()) m.close(); } }, icon("crop", 14), "从站立图切部件（不花钱）"))),
    S.failed ? failedBox() : null,
    !cut && S.data.rig?.sheet?.report ? h("div", { class: "stack-sm" }, h("b", {}, "现在用的这套部件（AI 部件图切的）"), reportBox(S.data.rig.sheet.report)) : null,
    CLR.restoreBox(S.id, S.asset.name, { close: () => m.close() }),
    K().id === "human" ? otherWays(() => m.close()) : null));
}

// ─── document ──────────────────────────────────────────────────────────────────

const actionInfo = id => S.work.actions?.find(a => a.id === id) || S.data.actions.find(a => a.id === id) || { id };
/** the game doesn't draw the weapon on this action (the 武器 column on the character page; dying by default) */
const weaponHidden = act => C.actionWeapon(actionInfo(act)) === "hide";

async function loadDoc() {
  const s = S, my = token, rig = s.data.rig, kind = kindOf(rig);
  s.doc = null;
  s.rev = s.data.rev;   // the version on the disk this document belongs to (rig-follow.js)
  s.pics = new Map();
  s.otherAnims = null;
  for (const p of rig.parts) if (!p.url) throw new Error(`部件「${partName(p.id)}」的图不见了，去「部件图」重新切一遍`);
  for (const [p, im] of await Promise.all(rig.parts.map(async p => [p, await loadRgba(p.url)]))) {
    s.pics.set(p.id, { rgba: im.rgba, w: im.w, h: im.h, blank: new Uint8ClampedArray(im.rgba.length) });
  }
  const sides = await FT.load(s, rig.parts), img = await loadRgba(s.data.stand.url);
  if (my !== token) return;
  s.stand = C.frameFromRegion(img.rgba, img.w, img.h);
  const labels = s.data.slice ? labelsFrom(s.data.slice.labels) : null;
  // the standing picture was made again since: the old cut doesn't fit on it any more
  // (the server gives no cut at all when the size is another one)
  s.standChanged = labels ? !labelsFit(labels, s.stand, kind) : Boolean(rig.slice);
  const doc = {
    body: kind.id,
    ...(labels && !s.standChanged
      ? { slice: { joints: clone(s.data.slice.joints), labels: packLabels(labels), pics: s.data.slice.pics || 1 }, z: Object.fromEntries(rig.parts.map(p => [p.id, p.z])) }
      : { parts: rig.parts.map(p => ({ id: p.id, parent: p.parent || null, pivot: p.pivot, at: p.at || p.pivot, z: p.z })), grip: rig.grip || null }),
    weaponZ: rig.weaponZ ?? R.DEFAULT_WEAPON_Z,
    weapon: s.data.weapons.some(w => w.id === rig.weapon) ? rig.weapon : null, weaponScale: HD.cleanScale(rig.weaponScale ?? 1), anims: {}, ...(sides ? { sides } : {})
  };
  // a fresh skeleton starts with the weapon previewed on the character page
  const known = localStorage.getItem(WEAPON_LS);
  // (not when he holds something in the picture already)
  if (kind.hands && !doc.weapon && !rig.parts.some(p => isThing(p.id)) && !Object.keys(rig.anims || {}).length && s.data.weapons.some(w => w.id === known)) doc.weapon = known;
  Object.assign(s, {
    doc, undo: [], redo: [], live: null, cuts: new Map(), found: null, lab: null, tint: null, rigRev: 0, rigKey: "", rig: null, broken: new Map(), pictures: new Map(), derived: new Map(), base: rig,
    mode: s.keep?.mode || "pose", act: s.keep?.act && s.data.actions.some(a => a.id === s.keep.act) ? s.keep.act : s.data.actions[0]?.id,
    frame: s.keep?.frame || 0, sel: kind.first, hover: null, hidden: new Set(), playing: false, legsStay: true, sameVolume: true, test: 0, jointSel: null, lastCut: null, baseBody: kind.id,
    tool: "brush", brush: 1, fillBy: "piece", better: null, prevOn: true, prevShown: -1, prevDirty: true, prevFrames: null,
    view: { z: 6, ox: 0, oy: 0, auto: true },
    opt: { layer: "all", left: false, onion: false, weapon: true, joints: true, ref: true, ghost: 100, tintOn: true, tint: 50, fx: true, fxSound: false, ...JSON.parse(localStorage.getItem(VIEW_LS) || "{}") }
  });
  s.opt.layer = "all"; s.opt.left = false;   // never start in a view that hides something
  if (s.mode === "slice" && !doc.slice) s.mode = "pose";
  // saved with another version of the cutting: the next save sends the cut again, so what is baked is what is shown
  s.savedSlice = doc.slice && sameAsSaved() ? sliceKey() : null;
  if (!partList().some(p => p.id === s.sel)) s.sel = rootId();
  MOT.open(s);
  await Promise.all([loadWeapon(doc.weapon), MOT.ready(rig)]);
  if (my !== token) return;
  s.news = { fresh: [], mine: [] };
  for (const a of s.data.actions) doc.anims[a.id] = loadAnim(a, rig);
  // animations of actions the character page no longer has: kept as they are
  for (const [k, a] of Object.entries(rig.anims || {})) if (!doc.anims[k]) s.otherAnims = { ...(s.otherAnims || {}), [k]: a };
  s.standAt = doc.slice ? { x: 0, y: 0, canvas: rgbaToCanvas(s.stand.rgba, s.stand.w, s.stand.h) } : alignStand();
  s.saved = docKey();
  s.better = betterCut();
  s.betterPics = betterPics();
  FT.news();
}

/**
 * A template's animation. One that fails on this figure (it should not) gives the standing figure instead: he can go on working,
 * and a line over the editor says which actions are affected.
 */
function animFor(all, template, opts) {
  const rig = withWeapon(all, opts?.weapon);
  try {
    const t = isScript(template) ? MOT.frames(rig, template, opts) : K().animationFor(rig, template, opts);
    if (t && S.broken.delete(template)) queueMicrotask(syncNews);
    return t;
  } catch (err) {
    console.error(err);
    if (!S.broken.has(template)) { S.broken.set(template, err.message); queueMicrotask(syncNews); }
    return { id: template, fps: 8, loop: template === "walk" || template === "idle", frames: [{ x: 0, y: 0, rot: {} }] };
  }
}
function oldAnimFor(rig, template, opts) { try { return K().oldAnimationFor(rig, template, opts); } catch (err) { console.error(err); return null; } }

/**
 * An action as the document has it. Saved frames that nobody changed by hand are dropped: the action follows its template,
 * also when the template moves differently now (S.news.fresh). Files from before `own` was saved: frames that are exactly
 * what the template, or the old template on the skeleton as it was saved, gives. Frames he made are never touched; when
 * their template is a newer one now he is told (S.news.mine).
 */
function loadAnim(a, rig) {
  const saved = rig.anims?.[a.id], template = saved ? saved.template || null : a.template || null, opts = { weapon: weaponNow() || undefined };
  // (a motion script saved with an older version moves as it did then: v; picked again, it is the new one)
  const t = template ? animFor(rigNow(), template, isScript(template) && saved ? { ...opts, v: saved.v || 1 } : opts) : null, frames = saved?.frames?.length ? saved.frames : null;
  const cut = Boolean(rig.slice), v = saved?.v || 1, behind = Boolean(t && frames && cut && !isScript(template) && v < K().templateVersion);
  const before = behind ? oldAnimFor({ ...rig, parts: rig.parts.map(p => ({ ...p, ...S.pics.get(p.id) })) }, template, { ...opts, v }) : null;
  const untouched = !frames || S.keep?.untouched?.includes(a.id) || (t && (saved.own === false || samePoses(frames, t.frames) || (before && saved.own === undefined && samePoses(frames, before.frames))));
  if (behind && !samePoses(frames, t.frames)) S.news[untouched ? "fresh" : "mine"].push(a.id);
  // the speed goes with the motion, unless he set his own
  const fps = untouched && before && saved.fps === before.fps ? t.fps : saved?.fps;
  return {
    template, fps: fps || t?.fps || clamp(Math.round(+actionInfo(a.id).fps || 8), 1, 60),
    loop: saved ? saved.loop !== false : t ? t.loop : Boolean(actionInfo(a.id).loop),
    frames: untouched ? null : clone(frames), ...(untouched ? (isScript(template) && saved && v < K().templateVersion ? { sv: v } : {}) : { v }),
    ...FXT.loaded(saved, frames?.length, untouched ? t?.frames.length : frames?.length)
  };
}

const SIZE_KEYS = ["w", "h", "lean", "round", "shut"];
/** the same poses (the server keeps 3 decimals) */
function samePoses(a, b) {
  const near = (u, v) => Math.abs((+u || 0) - (+v || 0)) < 0.002;
  const map = (u = {}, v = {}, f) => [...new Set([...Object.keys(u), ...Object.keys(v)])].every(k => f(u[k], v[k]));
  return a.length === b.length && a.every((p, i) => {
    const q = b[i];
    return near(p.x, q.x) && near(p.y, q.y) && Boolean(p.weaponBehind) === Boolean(q.weaponBehind) && Boolean(p.weaponFlip) === Boolean(q.weaponFlip) && near(p.weaponAt?.x, q.weaponAt?.x) && near(p.weaponAt?.y, q.weaponAt?.y) && Boolean(p.lookOwn) === Boolean(q.lookOwn) && map(p.look || {}, q.look || {}, (u, v) => (u || "") === (v || "")) &&
      map(p.rot, q.rot, near) && map(p.shift || {}, q.shift || {}, (u, v) => near(u?.x, v?.x) && near(u?.y, v?.y)) &&
      map(p.bend || {}, q.bend || {}, (u, v) => near(u?.x, v?.x) && near(u?.fold, v?.fold)) &&
      map(p.size || {}, q.size || {}, (u, v) => SIZE_KEYS.every(k => near(u?.[k], v?.[k])));
  });
}

const docKey = () => JSON.stringify(S.doc);
const dirty = () => docKey() !== S.saved;

// ─── the cut (which pixel of the standing picture belongs to which part) ───────

const packLabels = arr => { let s = ""; for (let i = 0; i < arr.length; i++) s += String.fromCharCode(65 + arr[i]); return s; };
const unpackLabels = s => { const a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i) - 65; return a; };
/** the server's form: numbers or base64 of the bytes */
const labelsFrom = v => (typeof v === "string" ? Uint8Array.from(atob(v), c => c.charCodeAt(0)) : Uint8Array.from(v || []));
const labelsToBase64 = arr => { let s = ""; for (const v of arr) s += String.fromCharCode(v); return btoa(s); };
const labelsFit = (lab, f, kind) => lab.length === f.w * f.h && lab.every((v, i) => (f.rgba[i * 4 + 3] >= 128) === v > 0 && v <= kind.parts.length);

/** the labels of the document (don't change them in place) */
function labelsNow() {
  const str = S.doc.slice.labels;
  if (S.lab?.str !== str) S.lab = { str, arr: unpackLabels(str) };
  return S.lab.arr;
}
const sliceKey = () => `${S.doc.body}|${JSON.stringify(S.doc.slice.joints)}|${S.doc.slice.labels}|${S.doc.slice.pics || 1}`;

/** the document's cut as parts with pixels: { rig, report } (the last few are kept: undo, redo) */
function cutNow() {
  const key = sliceKey(), have = S.cuts.get(key);
  if (have) return have;
  const c = K().rigFromLabels(S.stand, labelsNow(), S.doc.slice.joints, { pics: S.doc.slice.pics || 1 }), last = S.lastCut;
  for (const p of c.rig.parts) {
    // a part that stayed the same keeps its old picture, and with it everything already turned from it
    const q = last?.rig.parts.find(o => o.id === p.id);
    if (q && q.w === p.w && q.h === p.h && q.rgba.every((v, i) => v === p.rgba[i])) { p.rgba = q.rgba; p.blank = q.blank; }
    else p.blank = new Uint8ClampedArray(p.rgba.length);
  }
  if (S.cuts.size > 12) S.cuts.delete(S.cuts.keys().next().value);
  S.cuts.set(key, c);
  S.lastCut = c;
  return c;
}

/** the part pictures on the server are the ones cut here */
function sameAsSaved() {
  const parts = cutNow().rig.parts, near = (a, b) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
  return parts.length === S.pics.size && parts.every(p => {
    const q = S.pics.get(p.id), o = S.data.rig.parts.find(k => k.id === p.id);
    if (!q || q.w !== p.w || q.h !== p.h || !near(o.pivot, p.pivot) || !near(o.at, p.at)) return false;
    for (let i = 0; i < p.rgba.length; i += 4) {
      if (p.rgba[i + 3] < 128 ? q.rgba[i + 3] >= 128 : q.rgba[i + 3] < 128 || p.rgba[i] !== q.rgba[i] || p.rgba[i + 1] !== q.rgba[i + 1] || p.rgba[i + 2] !== q.rgba[i + 2]) return false;
    }
    return true;
  });
}

// ── is there a better automatic cut / places to look at ──

const SEEN_LS = "pp.rig.seen", seenList = () => { try { return JSON.parse(localStorage.getItem(SEEN_LS)) || []; } catch { return []; } };
const setSeen = k => localStorage.setItem(SEEN_LS, JSON.stringify([...seenList().filter(x => x !== k), k].slice(-200)));

/**
 * His saved cut never changes by itself. When it is an older automatic one he hasn't painted on, and the program would cut the
 * figure differently now, he is told (a cut from before that was written down: only when places in it look wrong that don't in
 * the new one). → { joints, labels, n: pixels that differ, parts: names } or null
 */
function betterCut() {
  const s = S, sl = s.data.slice, kind = K();
  if (!s.doc.slice || !sl || (sl.v || 1) >= kind.cutVersion() || sl.own || seenList().includes(cutSeen())) return null;
  try {
    const joints = kind.guessJoints(s.stand), lab = kind.guessLabels(s.stand, joints), had = labelsNow(), c = new Map();
    let n = 0, all = 0;
    for (let i = 0; i < lab.length; i++) { if (lab[i]) all++; if (lab[i] !== had[i]) { n++; c.set(lab[i], (c.get(lab[i]) || 0) + 1); } }
    if (n < Math.max(8, 0.015 * all)) return null;
    if (sl.own !== false && kind.checkCut(s.stand, had, s.doc.slice.joints).length <= kind.checkCut(s.stand, lab, joints).length) return null;
    return { body: kind.id, joints, labels: packLabels(lab), n, parts: [...c].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v]) => kind.parts[v - 1].name) };
  } catch (err) { console.error(err); return null; }
}
/** an older way of making the part pictures (only for people for now): offered once, he chooses. Nothing changes because he opened it */
function betterPics() {
  const s = S, kind = K();
  if (!s.doc.slice || (s.doc.slice.pics || 1) >= kind.pics || seenList().includes(picsSeen())) return null;
  return { pics: kind.pics };
}
const picsSeen = () => `pics${K().pics}:${S.id}`;
function takePics() {
  const b = S.betterPics;
  if (!b) return;
  S.betterPics = null;
  edit(d => { d.slice = { ...d.slice, pics: b.pics }; });
  syncNews();
  toast("换上了。不满意按 Ctrl+Z 就回到原来的", "ok");
}
function leavePics() { setSeen(picsSeen()); S.betterPics = null; syncNews(); }
function takeBetter() {
  const b = S.better;
  if (!b) return;
  S.better = null;
  if (S.mode !== "slice") setMode("slice");
  edit(d => { d.slice = { joints: clone(b.joints), labels: b.labels, pics: K().pics }; });
  syncNews();
  toast("换成新分的了。不满意按 Ctrl+Z 就回到原来的", "ok");
}
const cutSeen = () => `cut${K().id === "human" ? "" : K().id}${K().cutVersion()}:${S.id}`;
function leaveBetter() { setSeen(cutSeen()); S.better = null; syncNews(); }

const unsureKey = u => `ok:${S.id}:${u.text}:${Math.min(...u.px)}:${u.px.length}`;
/** places in the cut that look wrong, without the ones he said are right (while the brush is down: as before the stroke) */
function unsureNow() {
  if (!S.doc.slice) return [];
  const all = (S.live ? S.lastCut : cutNow())?.report?.unsure || [], seen = all.length ? seenList() : [];
  return all.filter(u => !seen.includes(unsureKey(u)));
}

const countsNow = () => { const n = new Array(K().parts.length + 1).fill(0); for (const v of labelsNow()) n[v]++; return n; };

/** the joint a part turns around, in the standing picture (joints the program didn't find: where it put the part) */
function jointPoint(id) {
  const j = S.doc.slice.joints[jointOf(id)];
  if (j) return j;
  const rig = rigNow();
  if (id === "grip") return rig.grip ? R.partToWorld(rig, R.forwardKinematics(rig, {}), rig.grip.part, rig.grip.x, rig.grip.y) : null;
  const q = R.forwardKinematics(rig, {})[id];
  return q ? { x: q.x, y: q.y } : null;
}

/** pixels the skeleton standing still has different from the standing picture (only a changed drawing order can do that) */
function restDiff() {
  const rig = rigNow();
  if (S.diff?.rev === S.rigRev) return S.diff.n;
  const rest = S.rest, f = S.stand, r = R.renderPose(rig, {}, { canvas: { x0: 0, y0: 0, w: f.w, h: f.h, ax: rest.ax, by: rest.by } }).all.rgba, b = rest.box;
  let n = b.x0 < 0 || b.y0 < 0 || b.x1 > f.w || b.y1 > f.h ? 1 : 0;
  for (let i = 0; i < r.length; i += 4) {
    const on = r[i + 3] >= 128;
    if (on !== f.rgba[i + 3] >= 128 || (on && (r[i] !== f.rgba[i] || r[i + 1] !== f.rgba[i + 1] || r[i + 2] !== f.rgba[i + 2]))) n++;
  }
  S.diff = { rev: S.rigRev, n };
  return n;
}

/** parts and grip of the document, whichever way it was made */
const partList = () => (S.doc.slice ? rigNow().parts : S.doc.parts);
const gripNow = () => (S.doc.slice ? rigNow().grip : S.doc.grip);

/** drawing order of a cut part: his, else the program's (a thing in the hand moves with the hand it is given to, unless he put it elsewhere) */
const zNow = (d, p) => (p.id === "held" && (d.z.held === 1.5 || d.z.held === 8.4) ? p.z : d.z[p.id] ?? p.z);

/** the document as a rig.js rig (rebuilt only when parts / grip / order changed) */
function rigNow() {
  const d = S.doc, key = (d.slice ? `${sliceKey()}|${JSON.stringify(d.z)}|${d.weaponZ}` : JSON.stringify([d.parts, d.grip, d.weaponZ])) + JSON.stringify(d.sides || 0);
  if (key !== S.rigKey) {
    const cut = d.slice ? cutNow().rig : null;
    S.rigKey = key;
    S.rigRev++;
    S.rig = {
      version: 1, view: "right", ...(d.body === "human" ? {} : { body: d.body }), slice: cut ? true : null, ...(cut?.pics ? { pics: cut.pics } : {}), height: cut ? cut.height : S.base.height, weaponZ: d.weaponZ, grip: cut ? cut.grip || null : d.grip,
      parts: (cut ? cut.parts.map(p => ({ ...p, parent: p.parent || null, z: zNow(d, p) })) : d.parts.map(p => ({ ...p, ...S.pics.get(p.id) }))).map(p => FT.dress(p, Boolean(cut)))
    };
    S.rig = FT.fill(S.rig, Boolean(cut));
    S.rest = R.restInfo(S.rig);
    S.reach = new Map();
  }
  return S.rig;
}
/** the figure as it is shown and baked: with a weapon of the library the one drawn in that hand is put away (shared/held.js). 调关节: all parts, as they were cut */
function bodyOut() {
  const all = rigNow(), w = S.mode === "joints" ? null : weaponNow();
  if (!w || !nearThing(all)) return all;
  if (S.out?.of !== all) { const rig = withWeapon(all, w); S.out = { of: all, rig, rest: R.restInfo(rig) }; }
  return S.out.rig;
}
/** … with the weapon's size (武器大小) when it isn't 1: shared/rig.js handOf puts it on every hand */
function rigOut() {
  const rig = bodyOut(), k = S.mode === "joints" ? 1 : HD.cleanScale(S.doc.weaponScale ?? 1);
  if (k === 1) return rig;
  if (S.sized?.of !== rig || S.sized.k !== k) S.sized = { of: rig, k, rig: { ...rig, weaponScale: k } };
  return S.sized.rig;
}
const restNow = () => (bodyOut() === S.rig ? S.rest : S.out.rest);

async function loadWeapon(id) {
  const s = S;
  if (!id || s.weapons.has(id)) return;
  const w = s.data.weapons.find(x => x.id === id);
  if (!w) return;
  try {
    const im = await loadRgba(w.url);
    let reach = 0;
    for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) if (im.rgba[(y * im.w + x) * 4 + 3] >= 128) reach = Math.max(reach, Math.hypot(x + 0.5 - w.grip.x, y + 0.5 - w.grip.y));
    s.weapons.set(id, { ...w, rgba: im.rgba, w: im.w, h: im.h, reach });
  } catch { toast(`武器「${w.name}」的图打不开`, "err"); }
}
const weaponNow = () => (S.doc.weapon ? S.weapons.get(S.doc.weapon) || null : null);
/** the same snapping the server bakes with */
const snapOpts = () => ({ snap: true, aim: weaponNow()?.aim ?? -45 });

/**
 * Standing (the first frame of 待机): new frames start from it. With a cut the body is exactly the standing picture,
 * so the weapon isn't given: 待机 with a weapon bends the near arm.
 */
const standPose = () => clone(animFor(rigNow(), "idle", { weapon: (!S.doc.slice && weaponNow()) || undefined }).frames[0]);

/** the frames of an action: its own, or the template's (made again when joints / weapon changed) */
function framesOf(act = S.act) {
  const a = S.doc.anims[act];
  if (a.frames) return a.frames;
  rigNow();
  const key = `${S.rigRev}|${S.doc.weapon}|${a.template}|${a.sv || 0}`;
  const have = S.derived.get(act);
  if (have?.key === key) return have.frames;
  const t = a.template && animFor(S.rig, a.template, { weapon: weaponNow() || undefined, ...(a.sv ? { v: a.sv } : {}) });
  const frames = t ? t.frames : [standPose()];
  S.derived.set(act, { key, frames });
  return frames;
}
const frameCount = () => framesOf().length;
const poseNow = () => framesOf()[clamp(S.frame, 0, frameCount() - 1)];
/** frames that can be changed (a template's become this action's own) */
function ownFrames() {
  const a = S.doc.anims[S.act];
  if (!a.frames) { a.frames = clone(framesOf()); a.v = K().templateVersion; }
  return a.frames;
}
const ownPose = () => ownFrames()[S.frame];

// ─── undo / redo ───────────────────────────────────────────────────────────────

const where = () => ({ act: S.act, frame: S.frame, mode: S.mode });

/** one change = one undo step */
function edit(fn) {
  if (S.live) endLive();
  const before = docKey(), at = where();
  fn(S.doc);
  pushUndo(before, at);
}
function pushUndo(before, at) {
  if (docKey() !== before) {
    S.undo.push({ doc: before, at });
    if (S.undo.length > MAX_UNDO) S.undo.shift();
    S.redo.length = 0;
  }
  changed();
}
/** a drag or a slider: many small changes, one undo step */
function liveEdit(fn) {
  if (!S.live) S.live = { before: docKey(), at: where() };
  fn(S.doc);
  changed({ live: true });
}
function endLive() {
  const l = S.live;
  S.live = null;
  if (l) pushUndo(l.before, l.at);
}
function cancelLive() {
  if (!S.live) return;
  S.doc = JSON.parse(S.live.before);
  S.live = null;
  changed();
}

async function step(from, to) {
  if (S.live || S.stepping || !from.length) return;
  if (from.at(-1).op) {   // something about the list of actions (rig-acts.js)
    const s = S, e = from.at(-1), back = from === s.undo;
    s.stepping = true;
    try { if (await (back ? e.op.undo() : e.op.redo()) && S === s) { from.splice(from.lastIndexOf(e), 1); to.push(e); } } finally { s.stepping = false; }
    if (S === s) syncTop();
    return;
  }
  const s = S, e = from.pop(), look = () => { const a = s.doc.anims[s.act]; return JSON.stringify([a?.fx, a?.template]); }, was = look();
  // going back the other way ends up at the frame that is selected now
  to.push({ doc: docKey(), at: s.act === e.at.act && s.mode === e.at.mode ? where() : e.at });
  s.doc = ACT.fit(JSON.parse(e.doc));
  if (!s.doc.anims[e.at.act]) e.at = { ...e.at, act: s.act, frame: s.frame };
  await loadWeapon(s.doc.weapon);
  if (S !== s) return;
  const moved = s.act !== e.at.act;
  FR.none();
  s.act = e.at.act; s.frame = e.at.frame;
  setPlaying(false);
  if (s.mode !== e.at.mode) { setMode(e.at.mode); return; }
  if (moved || was !== look()) fitIfAuto();
  changed();
}
const undo = () => step(S.undo, S.redo);
const redo = () => step(S.redo, S.undo);

/** redraw everything that shows the document */
function changed({ live = false } = {}) {
  if (!U) return;
  // another kind of body (also by undo): other parts, other buttons
  if (U.body !== S.doc.body) { S.jointSel = null; S.hidden.clear(); S.hover = null; U.layerSeg.sync(); syncBar(); fixSelection(); syncNews(); fitAfterKind(); }
  if (S.mode === "slice") {
    S.prevDirty = true;
    if (!live) { S.frame = clamp(S.frame, 0, frameCount() - 1); drawStrip(); }
    drawParts(); syncPanel(); syncTop(); requestDraw();
    return;
  }
  fixSelection();
  S.frame = clamp(S.frame, 0, frameCount() - 1);
  if (S.fxSel && !FXT.selected()) S.fxSel = null;   // undone, or another action
  if (live) { const c = U.thumbs.children[S.frame]?.querySelector("canvas"); if (S.mode === "pose" && c) drawThumb(c, poseNow(), thumbBox(), U.thumbScale); }
  else { drawStrip(); drawParts(); }
  syncPanel();
  syncTop();
  requestDraw();
}

// ─── saving and baking ─────────────────────────────────────────────────────────

/** one request (rig-save.js decides when). quiet: no message when it fails again → is it on the disk */
async function save({ quiet = false } = {}) {
  if (!S?.doc || S.busy || S.saving || FOL.clashing()) return false;
  if (S.live) endLive();
  const s = S, key = docKey(), d = clone(s.doc), cutKey = d.slice ? sliceKey() : null, cutLabels = d.slice ? labelsNow() : null;
  // everything is taken now: he may go on painting while the server is busy
  const kind = K(), rig = { version: 1, view: "right", height: rigNow().height, weaponZ: d.weaponZ, grip: gripNow(), parts: rigNow().parts.map(p => ({ id: p.id, parent: p.parent || null, pivot: p.pivot, at: p.at, z: p.z, ...FT.toSave(p, d.sides) })) };
  let refused = null;   // somebody else (an AI, another window) has saved meanwhile
  s.saving = true;
  syncTop();
  try {
    const anims = { ...((kind.id === s.baseBody && s.otherAnims) || {}) };
    for (const [k, a] of Object.entries(d.anims)) if (a.frames || a.template) anims[k] = { template: a.template, fps: a.fps, loop: a.loop, frames: clone(framesOf(k)), own: Boolean(a.frames), v: a.frames ? a.v || kind.templateVersion : a.sv || kind.templateVersion, ...FXT.saved(k) };
    if (d.slice && cutKey !== s.savedSlice) {
      const c = await post(`/api/rig/${s.id}/slice`, { joints: d.slice.joints, labels: labelsToBase64(cutLabels), body: kind.id, pics: d.slice.pics || 1, base: s.rev });
      if (c.changed) { refused = c; return false; }
      if (!c.ok) throw new Error(c.error);
      s.savedSlice = cutKey;
      s.rev = c.rev ?? s.rev;
    }
    const r = await post(`/api/rig/${s.id}`, { rig, anims, weapon: d.weapon, weaponScale: HD.cleanScale(d.weaponScale ?? 1), base: s.rev }, "PUT");
    if (r.changed) { refused = r; return false; }
    if (!r.ok) throw new Error(r.error);
    s.rev = r.rev;
    s.data = { ...s.data, rig: r.rig, slice: r.slice ?? s.data.slice };
    s.saved = key;
    FT.saved(s, d.sides, r.rig.parts);
    return true;
  } catch (err) {
    if (!quiet) toast(`没存上：${err.message}。改动还在，会自己再试`, "err");
    return false;
  } finally {
    s.saving = false;
    if (S === s) syncTop();
    if (refused && S === s) FOL.refused(refused).catch(err => toast(`保存失败：${err.message}`, "err"));
  }
}

/** the same parts, joints, pixels and weapon, so only actions are different */
const bodyOf = d => JSON.stringify([d.rig.body || "human", d.rig.parts.map(({ url, ...p }) => p), d.rig.grip || null, d.rig.weaponZ, d.slice ? [d.slice.joints, d.slice.labels] : null]);
/** the actions as they are in an answer of GET /api/rig, in the form of the document; null = it isn't the same skeleton */
function animsOf(data) {
  if (bodyOf(data) !== bodyOf(S.data)) return null;
  const s = S, news = s.news, keep = s.keep;
  s.news = { fresh: [], mine: [] }; s.keep = null;
  try { return Object.fromEntries(s.data.actions.map(a => [a.id, loadAnim(a, data.rig)])); } finally { s.news = news; s.keep = keep; }
}
/**
 * What is on the disk now becomes the document (rig-follow.js). Only actions are different: one step of undo, he stays where he is. keep: actions of his that
 * stay as they are here. Other parts or pixels: everything is read again (then there is no way back with undo).
 * onlyClean: not when he has begun something in the meantime → false, nothing is changed.
 */
async function takeDisk(data, { keep = [], onlyClean = false } = {}) {
  const s = S;
  await Promise.all([MOT.ready(data.rig), loadWeapon(data.rig.weapon)]);
  if (S !== s || (onlyClean && (s.live || s.drag || s.busy || s.saving || dirty()))) return false;
  const theirs = animsOf(data);
  if (!theirs) {
    s.data = { ...s.data, ...data };
    s.keep = { act: s.act, mode: s.mode, frame: s.frame };
    closeEditor();
    await show();
    return true;
  }
  const weapon = s.data.weapons.some(w => w.id === data.rig.weapon) ? data.rig.weapon : null, size = HD.cleanScale(data.rig.weaponScale ?? 1), was = JSON.parse(s.saved), mine = Object.fromEntries(keep.map(k => [k, s.doc.anims[k]]));
  setPlaying(false);
  s.data = { ...s.data, rig: data.rig, slice: data.slice ?? s.data.slice, rev: data.rev };
  s.rev = data.rev;
  edit(d => { d.anims = { ...theirs, ...mine }; if (d.weapon === was.weapon || !keep.length) d.weapon = weapon; if ((d.weaponScale ?? 1) === (was.weaponScale ?? 1) || !keep.length) d.weaponScale = size; if (!keep.length) for (const k of ["slice", "z", "parts", "grip", "weaponZ", "sides"]) if (k in was) d[k] = was[k]; else if (k === "sides") delete d.sides; });
  s.saved = JSON.stringify({ ...s.doc, ...Object.fromEntries(["slice", "z", "parts", "grip", "weaponZ"].filter(k => k in was).map(k => [k, was[k]])), ...(was.sides ? { sides: was.sides } : { sides: undefined }), weapon, weaponScale: size, anims: theirs });
  fitIfAuto();
  changed();
  return true;
}
/**
 * Actions whose baked frames on the character page are not what the skeleton gives now (poses, parts, weapon or speed changed
 * since, or the template moves differently).
 */
export async function staleActions() {
  if (!S?.doc) return [];
  const { work } = await api(`/api/character/${S.id}/work?again`);
  return staleCells(work);
}
async function staleCells(work) {
  const s = S, out = [];
  for (const a of s.data.actions) {
    const c = work.cells?.[`${a.id}|right`], an = s.doc.anims[a.id];
    if (c?.mode !== "rig" || !c.file || !(an.frames || an.template)) continue;
    let im = null;
    try { im = await loadRgba(`/data/library/${s.id}/${c.file}?v=${encodeURIComponent(work.updatedAt || "")}`); } catch { /* gone: bake again */ }
    if (S !== s) return [];
    if (!im || !sameBaked(c, im, an, framesOf(a.id)) || !FXT.sameBaked(a.id, c, bakeShift())) out.push(a.id);
  }
  return out;
}
/** the server's anchor: the body centre of the skeleton standing, so many columns right of the rig's own */
function bakeShift() { const still = R.renderPose(rigOut(), {}, { margin: 0 }).all; return C.bodyCenterX(still.rgba, still.w, still.h) - still.ax; }
function sameBaked(c, im, an, poses) {
  if (c.count !== poses.length || c.fps !== an.fps || (c.loop !== false) !== an.loop || im.w !== c.frameW * c.count) return false;
  const rig = rigOut(), dx = bakeShift();
  const b = R.bakeAnimation(rig, { frames: poses }, snapOpts()), near = (u, v) => Math.abs(u - v) < 0.03;
  const solid = (px, i) => px[i * 4 + 3] >= 128;
  return b.frames.every(({ all: f }, k) => {
    const h = b.hands[k], q = c.hands?.[k];
    if (Boolean(h) !== Boolean(q) || (h && !(near(h.dx - dx, q.dx) && near(h.dy, q.dy) && near(h.angle, q.angle) && Boolean(h.behind) === Boolean(q.behind)))) return false;
    let left = 0;
    for (let i = 0; i < f.w * f.h; i++) if (solid(f.rgba, i)) left++;
    for (let y = 0; y < c.frameH; y++) for (let x = 0; x < c.frameW; x++) {
      const i = y * im.w + k * c.frameW + x;
      if (!solid(im.rgba, i)) continue;
      const X = x - c.cx + f.ax + dx, Y = y - c.base + f.by, j = Y * f.w + X;
      if (X < 0 || Y < 0 || X >= f.w || Y >= f.h || !solid(f.rgba, j) || [0, 1, 2].some(n => f.rgba[j * 4 + n] !== im.rgba[i * 4 + n])) return false;
      left--;
    }
    return left === 0;
  });
}

// ─── pictures of poses ─────────────────────────────────────────────────────────

const handAt = (hand, rest) => ({ x: rest.ax + 0.5 + hand.dx, y: rest.by + 1 + hand.dy, angle: hand.angle, flip: Boolean(hand.flip), ...HD.scaleField(hand.scale) });

/** the world box of some poses, weapon included: { x0, y0, x1, y1 } */
function boxOf(poses, weapon) {
  const rig = rigOut(), rest = restNow(), w = weapon ? weaponNow() : null;
  const cv = R.canvasForAnimation(rig, poses, 1);
  let x0 = cv.x0, y0 = cv.y0, x1 = cv.x0 + cv.w, y1 = cv.y0 + cv.h;
  if (w) for (const p of poses) {
    const hand = R.handFor(rig, p, snapOpts());
    if (!hand) break;
    const m = HD.weaponMatrix(handAt(hand, rest), w.grip, w.aim);
    for (const [x, y] of [[0, 0], [w.w, 0], [0, w.h], [w.w, w.h]]) {
      const X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5];
      x0 = Math.min(x0, Math.floor(X)); x1 = Math.max(x1, Math.ceil(X)); y0 = Math.min(y0, Math.floor(Y)); y1 = Math.max(y1, Math.ceil(Y));
    }
  }
  return { x0, y0, x1, y1 };
}

/**
 * One pose as a picture: { canvas, x0, y0, w, h, blade (the weapon's own pixels or null) }, x0 / y0 = world pixel of its corner.
 * Drawn like the game draws the baked layers: back → weapon → front.
 */
function picture(pose, { layer = "all", weapon = true, hidden = null } = {}) {
  const rig = rigOut(), rest = restNow(), w = weapon && layer === "all" ? weaponNow() : null;
  const key = `${S.rigRev}|${rig === S.rig ? "" : "out"}|${w ? w.id : ""}|${S.doc.weapon}|${rig.weaponScale || 1}|${layer}|${hidden ? [...hidden].join() : ""}|${JSON.stringify(pose)}`;
  const have = S.pictures.get(key);
  if (have) return have;
  const b = boxOf([pose], Boolean(w)), W = b.x1 - b.x0, H = b.y1 - b.y0;
  const cv = { x0: b.x0, y0: b.y0, w: W, h: H, ax: rest.ax - b.x0, by: rest.by - b.y0 };
  const shown = hidden?.size ? { ...rig, parts: rig.parts.map(p => (hidden.has(p.id) ? { ...p, rgba: p.blank } : p)) } : rig;
  const r = R.renderPose(shown, pose, { canvas: cv, ...snapOpts() });
  let out, blade = null;
  if (layer !== "all") out = r[layer].rgba;
  else {
    const hand = w && !hidden?.has("weapon") ? R.handFor(rig, pose, snapOpts()) : null;
    if (hand) {
      blade = new Uint8ClampedArray(W * H * 4);
      const at = handAt(hand, rest);
      R.drawSprite(blade, W, H, w.rgba, w.w, w.h, HD.weaponMatrix({ ...at, x: at.x - b.x0, y: at.y - b.y0 }, w.grip, w.aim));
      out = r.back.rgba.slice();
      for (const top of [blade, r.front.rgba]) for (let i = 0; i < out.length; i += 4) if (top[i + 3] >= 128) { out[i] = top[i]; out[i + 1] = top[i + 1]; out[i + 2] = top[i + 2]; out[i + 3] = top[i + 3]; }
    } else out = r.all.rgba;
  }
  let bladeLow = -1;   // how far the weapon goes below the ground line
  if (blade) for (let i = blade.length - 1; i > 0; i -= 4) if (blade[i] >= 128) { bladeLow = b.y0 + Math.floor(i / 4 / W) - rest.by; break; }
  const pic = { canvas: rgbaToCanvas(out, W, H), x0: b.x0, y0: b.y0, w: W, h: H, blade, bladeLow };
  if (S.pictures.size > 300) S.pictures.delete(S.pictures.keys().next().value);
  S.pictures.set(key, pic);
  return pic;
}

function tinted(canvas, color) {
  const c = document.createElement("canvas");
  c.width = canvas.width; c.height = canvas.height;
  const g = c.getContext("2d");
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** where the standing picture lies in the rig's world (the shift that matches the most pixels) */
function alignStand() {
  const rest = restNow(), f = S.stand, r = R.renderPose(S.rig, {}, { margin: 0 }).all, rx0 = rest.ax - r.ax, ry0 = rest.by - r.by;
  const gx = Math.round((rest.box.x0 + rest.box.x1 - f.w) / 2), gy = rest.by - f.by;
  let best = null;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -10; dx <= 10; dx++) {
    const X = gx + dx, Y = gy + dy;
    let n = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4, u = X + x - rx0, v = Y + y - ry0;
      if (f.rgba[i + 3] < 128 || u < 0 || v < 0 || u >= r.w || v >= r.h) continue;
      const k = (v * r.w + u) * 4;
      if (r.rgba[k + 3] < 128) continue;
      n += Math.abs(f.rgba[i] - r.rgba[k]) + Math.abs(f.rgba[i + 1] - r.rgba[k + 1]) + Math.abs(f.rgba[i + 2] - r.rgba[k + 2]) < 60 ? 3 : 1;
    }
    if (!best || n > best.n) best = { n, x: X, y: Y };
  }
  return { x: best.x, y: best.y, canvas: rgbaToCanvas(f.rgba, f.w, f.h) };
}

// ─── the page ──────────────────────────────────────────────────────────────────

function iconBtn(ico, title, onclick, attrs = {}) {
  return h("button", { class: "btn ghost icon-only sm", type: "button", title, "aria-label": title, onclick, ...attrs }, icon(ico, 14));
}
/** a small group of buttons of which one is on: [[value, label, title]] */
function segmented(items, get, set, name) {
  const btns = items.map(([v, label, title]) => h("button", { type: "button", title, "data-seg": `${name}:${v}`, onclick: () => { set(v); sync(); } }, label));
  const sync = () => btns.forEach((b, i) => b.classList.toggle("on", items[i][0] === get()));
  sync();
  return { el: h("div", { class: "rig-seg" }, btns), sync };
}
function toggle(label, title, name, after = requestDraw) {
  const b = h("button", { type: "button", class: "rig-toggle", title, "data-opt": name, onclick: () => { S.opt[name] = !S.opt[name]; saveOpts(); sync(); after(); } }, label);
  const sync = () => { b.classList.toggle("on", Boolean(S.opt[name])); b.setAttribute("aria-pressed", String(Boolean(S.opt[name]))); };
  sync();
  return b;
}
const saveOpts = () => localStorage.setItem(VIEW_LS, JSON.stringify(S.opt));

function showEditor() {
  closeEditor();
  const canvas = h("canvas", { class: "rig-canvas", tabindex: "-1" });
  const stage = h("div", { class: "rig-stage" }, canvas);
  U = { canvas, stage, raf: 0, playRaf: 0, panelKey: "", syncs: [], thumbScale: 1 };
  U.modeSeg = segmented([["slice", "分部件", "站立图上哪块像素归哪个部件，分错了涂一下"], ["joints", "调关节", "改关节点和握点的位置"], ["pose", "摆姿势", "转动部件、做动画帧"]], () => S.mode, m => (m === "slice" && !S.doc.slice ? askSlice() : setMode(m)), "mode");
  U.kind = h("select", { class: "inp", "data-field": "kind", onchange: e => { const v = e.target.value; e.target.blur(); changeBody(v); } }, KINDS.map(k => h("option", { value: k.id, title: k.about }, k.name)));
  U.undoBtn = h("button", { class: "btn ghost sm", type: "button", "data-act": "undo", title: "撤销 (Ctrl+Z)。存过以后也能退", onclick: undo }, icon("undo", 13), "撤销");
  U.redoBtn = h("button", { class: "btn ghost sm", type: "button", "data-act": "redo", title: "重做 (Ctrl+Y)", onclick: redo }, icon("redo", 13), "重做");

  U.layerSeg = segmented([["all", "全部"], ["back", "身后层", "只看剑后面的部件"], ["front", "前手层", "只看剑前面的部件（握剑的手）"]], () => S.opt.layer, v => { S.opt.layer = v; requestDraw(); }, "layer");
  U.zoomTag = h("span", { class: "mono small rig-zoom" });
  U.onionBtn = toggle("淡影", "把上一帧淡淡地垫在后面，看动作连不连贯", "onion");
  U.refBtn = toggle("站立图", "把原来的站立图淡淡地垫在后面，对照关节位置", "ref");
  U.weaponBtn = toggle("武器", "画不画武器", "weapon", () => { fitIfAuto(); changed(); });
  U.jointsBtn = toggle("关节点", "画不画关节点和骨头线", "joints");
  U.fxBtn = toggle("特效", "画不画特效；摆姿势时挡住了就先关掉", "fx", () => { fitIfAuto(); requestDraw(); });
  U.leftSeeBtn = toggle("朝左看", "左右翻过来看（朝左的动画就是这样翻的），也能照样改", "left", () => { fitIfAuto(); requestDraw(); });
  const tint = h("input", { type: "range", min: 10, max: 100, value: S.opt.tint, title: "颜色涂得多浓", "data-range": "tint", oninput: () => { S.opt.tint = +tint.value; S.opt.tintOn = true; U.tintBtn.classList.add("on"); requestDraw(); }, onchange: () => { saveOpts(); tint.blur(); } });
  U.tintBtn = toggle("部件颜色", "每个部件盖一层自己的颜色；关掉就是原图 (C)", "tintOn");
  U.tintBox = h("label", { class: "rig-inline rig-tint" }, "浓淡", tint);
  U.backBtn = h("button", { type: "button", class: "btn ghost sm", "data-act": "back", title: "画面的底色：看不清描边或者浅色的地方就换一下", onclick: () => { S.opt.back = lightBack() ? "dark" : "light"; saveOpts(); syncBack(); requestDraw(); S.prevDirty = true; } });
  const viewBar = h("div", { class: "rig-viewbar" },
    U.layerSeg.el, U.tintBtn, U.tintBox, U.onionBtn, U.refBtn, U.weaponBtn, U.fxBtn, U.jointsBtn, U.leftSeeBtn,
    h("span", { class: "grow" }),
    U.backBtn, iconBtn("zoomOut", "缩小（滚轮往下）", () => zoomBy(-1)), U.zoomTag, iconBtn("zoomIn", "放大（滚轮往上）", () => zoomBy(1)),
    h("button", { class: "btn ghost sm", title: "整个人都放进画面里 (F)", "data-act": "fit", onclick: () => { S.view.auto = true; fitIfAuto(); requestDraw(); } }, "适应"));
  U.hint = h("span", { class: "grow" });
  U.ground = h("span", { class: "rig-ground" });

  U.parts = h("div", { class: "rig-parts" });
  U.upBtn = h("button", { class: "btn sm grow", "data-act": "z-up", title: "往前挪一层（挡住别的部件）", onclick: () => moveZ(1) }, icon("arrowUp", 12), "往前");
  U.downBtn = h("button", { class: "btn sm grow", "data-act": "z-down", title: "往后挪一层（被别的部件挡住）", onclick: () => moveZ(-1) }, icon("chevronDown", 12), "往后");
  U.panel = h("div", { class: "rig-props" });
  U.zBtns = h("div", { class: "row nowrap rig-zbtns" }, U.upBtn, U.downBtn);
  U.partsTitle = h("div", { class: "rig-panel-title rig-panel-head" });
  U.propsTitle = h("div", { class: "rig-panel-title rig-panel-head" });
  U.preview = h("canvas", { class: "rig-preview", title: "点一下停住 / 接着动 (空格)", onclick: () => setPreview(!S.prevOn) });

  U.tabs = ACT.open(S);
  FR.open(S);
  U.playBtn = h("button", { class: "btn sm rig-play", "data-act": "play", title: "播放 / 停 (空格)", onclick: togglePlay });
  U.fps = h("input", { class: "inp", type: "number", min: 1, max: 60, "data-field": "fps", onkeydown: enterBlurs, onchange: e => { const v = clamp(Math.round(+e.target.value || 8), 1, 60); edit(d => { d.anims[S.act].fps = v; }); e.target.value = v; } });
  U.loop = h("input", { type: "checkbox", "data-field": "loop", onchange: e => { const v = e.target.checked; edit(d => { d.anims[S.act].loop = v; }); } });
  U.delBtn = h("button", { class: "btn ghost sm danger", "data-act": "del-frame", title: "删掉选中的帧 (Delete)", onclick: () => FR.remove() }, icon("trash", 13), "删帧");
  U.overBtn = h("button", { class: "btn sm", type: "button", "data-act": "paste-pose", title: "选中的帧换成复制的姿势（别的动作、同体型的别的人物也行）", onclick: () => FR.over() }, "贴姿势");
  U.leftBtn = iconBtn("arrowLeft", "选中的帧往前挪（也可以直接拖小图）", () => moveFrame(S.frame, S.frame - 1), { "data-act": "frame-left" });
  U.rightBtn = iconBtn("arrowRight", "选中的帧往后挪（也可以直接拖小图）", () => moveFrame(S.frame, S.frame + 1), { "data-act": "frame-right" });
  U.thumbs = h("div", { class: "rig-thumbs" });
  U.fx = FXT.open(S, U);

  const bar = (act, ico, label, title, onclick, cls = "") => h("button", { class: `btn sm ${cls}`, type: "button", "data-act": act, title, onclick }, ico ? icon(ico, 13) : null, label);
  S.el.replaceChildren(U.root = h("div", { class: "rig-editor", onclick: e => { if (e.detail) e.target.closest?.("button, input[type=checkbox]")?.blur(); } },
    h("div", { class: "rig-top" },
      U.modeSeg.el,
      h("span", { class: "rig-sep" }),
      h("label", { class: "rig-inline rig-kind", title: "它是哪一种：部件怎么分、怎么动都不一样。程序认错了就在这里改" }, h("span", {}, "体型"), U.kind),
      h("span", { class: "rig-sep" }), U.undoBtn, U.redoBtn,
      h("span", { class: "grow" }),
      bar("parts-sheet", "crop", "换部件", "重新从站立图切，或者用 AI 部件图", openSheetDialog),
      bar("clear-rig", "trash", "清除骨骼", "把这个人物的骨骼整个清掉，从头再来（能恢复）", clearClick, "ghost danger")),
    noticeBar(), FOL.open(S), U.draft = h("div", { class: "rig-news hidden" }), U.news = h("div", { class: "rig-news hidden" }),
    h("div", { class: "rig-main" },
      h("div", { class: "rig-panel rig-left" },
        U.partsTitle, U.parts, U.zBtns),
      h("div", { class: "rig-center" }, viewBar, stage, h("div", { class: "rig-status" }, U.hint, U.ground)),
      h("div", { class: "rig-panel rig-right" }, U.propsTitle, U.panel)),
    h("div", { class: "rig-strip" },
      h("div", { class: "rig-strip-bar" },
        U.tabs,
        h("span", { class: "rig-sep" }),
        U.playBtn,
        h("label", { class: "rig-inline" }, U.fps, "帧/秒"),
        h("label", { class: "check small" }, U.loop, "循环"),
        bar("template", "bone", "换动作 / AI…", "挑一个现成的动作，或者让 AI 做一个", () => MOT.choose(), "rig-motion-btn"),
        bar("own-motion", "bookmark", "存成我的动作", "把这个动作存进「我的动作」，别的人物也能用", () => OWN.keep()),
        h("span", { class: "grow" }),
        U.sliceTip = h("span", { class: "muted small rig-slice-tip" }, "点小图停在那一帧"),
        U.fx.addBtn,
        h("span", { class: "rig-frame-btns" },
          bar("add-frame", "plus", "加帧", "在选中的帧后面加一帧（站着的样子）", () => insertFrame(false)),
          bar("copy-frame", "copy", "复制帧", "再来一份，放在它后面 (Ctrl+D)", () => FR.twice()),
          bar("copy-pose", null, "复制姿势", "复制选中的帧 (Ctrl+C)。到别的帧点「贴姿势」就换成它，按 Ctrl+V 就放在后面", () => { FR.copy(); syncStrip(); }),
          U.overBtn, U.delBtn, U.leftBtn, U.rightBtn)),
      h("div", { class: "rig-lines" },
        h("div", { class: "rig-gutter" }, h("b", {}, "帧"), U.fx.label),
        U.scroll = h("div", { class: "rig-scroll" }, U.thumbs, U.fx.track)))));
  mountBar(() => SAVE.flush());
  SAVE.open(S, U.root);
  syncBack();

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", () => { if (!S.drag && S.hover) { S.hover = null; requestDraw(); } });
  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1, devicePoint(e)); }, { passive: false });
  document.addEventListener("keydown", onKey);
  window.addEventListener("beforeunload", onBeforeUnload);
  let high = thumbH();
  /* (messages come up over the corner of the canvas, never over the frames or the properties: rig.css) */
  const toastSpot = () => { const b = stage.getBoundingClientRect(), st = document.documentElement.style; st.setProperty("--rig-toast-x", `${Math.max(0, Math.round(innerWidth - b.right))}px`); st.setProperty("--rig-toast-y", `${Math.max(0, Math.round(innerHeight - b.bottom))}px`); };
  U.ro = new ResizeObserver(() => { toastSpot(); fitIfAuto(); requestDraw(); if (high !== thumbH()) { high = thumbH(); drawStrip(); } });
  U.ro.observe(stage);
  // light and dark can be switched while this is open
  U.themes = new MutationObserver(() => { syncBack(); S.prevDirty = true; requestDraw(); });
  U.themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  setPlaying(false);
  setMode(S.mode);
  syncNews();
  FXT.lostNote();
  takeDraft();
}

/** paste is there when there is something to paste */
function syncStrip() { if (U) U.overBtn.disabled = !FR.canPaste(); }

/** the picture's background: his choice, else like the page (theme) */
const lightBack = () => (S.opt.back ? S.opt.back === "light" : document.documentElement.dataset.theme === "light");
function syncBack() { const l = lightBack(); paper = null; U.root.dataset.back = l ? "light" : "dark"; U.backBtn.textContent = l ? "深底" : "浅底"; }
/** → the two colours of the checker (tokens.css, or the other theme's when he chose that: rig.css), what lies over it below the ground. Read again when the theme or his choice changes */
let paper = null;
const backColors = () => { if (!paper) { const c = getComputedStyle(U.root), v = n => c.getPropertyValue(n).trim(); paper = [v("--checker-a"), v("--checker-b"), lightBack() ? "rgba(120, 190, 176, 0.3)" : "rgba(22, 74, 66, 0.4)"]; } return paper; };

// ── what was not on the disk when the window was closed (rig-save.js) ──

const b64 = a => { let t = ""; for (let i = 0; i < a.length; i += 8192) t += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(t); };
/** his own forward feet are pictures outside the document */
const draftPics = () => Object.fromEntries([...new Set(Object.values(S.doc.sides || {}))].map(k => [k, S.sidePics.get(k)]).filter(([, p]) => p).map(([k, p]) => [k, { w: p.w, h: p.h, pivot: p.pivot, rgba: b64(p.rgba) }]));
async function takeDraft() {
  const s = S, d = SAVE.left(s.id);
  if (!d) return;
  if (d.doc === docKey()) { SAVE.drop(s.id); return; }   // (it did get through)
  const put = async () => {
    let doc;
    try { doc = JSON.parse(d.doc); } catch { SAVE.drop(s.id); return false; }
    for (const [k, p] of Object.entries(d.pics || {})) s.sidePics.set(k, { w: p.w, h: p.h, pivot: p.pivot, rgba: Uint8ClampedArray.from(atob(p.rgba), c => c.charCodeAt(0)), own: true });
    await loadWeapon(doc.weapon);
    if (S !== s || Boolean(doc.slice) !== Boolean(s.doc.slice) || (doc.slice && doc.slice.labels.length !== s.doc.slice.labels.length)) return false;
    edit(() => { s.doc = ACT.fit(doc); });
    fitIfAuto(); changed();
    return true;
  };
  // the same skeleton as then: just go on. (an undo step like any other)
  if (d.rev === s.rev) { if (await put()) toast("上次关得太快，没存完的改动补上了。不要就按 Ctrl+Z", "ok"); else SAVE.drop(s.id); return; }
  const t = new Date(d.at), two = n => String(n).padStart(2, "0"), shut = () => { U.draft.classList.add("hidden"); U.draft.replaceChildren(); };
  U.draft.replaceChildren(h("div", { class: "callout warn rig-notice", "data-notice": "draft" }, icon("warn", 15),
    h("span", { class: "grow" }, h("b", {}, `${t.getMonth() + 1} 月 ${t.getDate()} 日 ${two(t.getHours())}:${two(t.getMinutes())} 有改动没存上`), "，后来这个人物又在别处改过。要放回那时的改动吗？放回去以后能按 Ctrl+Z 退回来。"),
    h("button", { class: "btn sm primary", "data-act": "draft-take", onclick: async () => { shut(); if (!(await put())) toast("那时的部件和现在的对不上，放不回去了", "err"); } }, "放回来"),
    h("button", { class: "btn sm", "data-act": "draft-drop", onclick: () => { shut(); SAVE.drop(s.id); } }, "不要了")));
  U.draft.classList.remove("hidden");
}

const actionNames = ids => ids.map(k => `「${S.data.actions.find(a => a.id === k)?.name || k}」`).join("");

/** a line over the editor: the templates move differently now / what is baked is older than the skeleton */
function syncNews() {
  if (!U) return;
  // (news about the skeleton as it was opened; he made it another kind of body since: they don't fit any more)
  const same = S.doc.body === S.baseBody, { fresh, mine } = same ? S.news : { fresh: [], mine: [] }, better = same ? S.better : null, pics = same && !better ? S.betterPics : null, bad = S.data.actions.filter(a => S.broken.has(S.doc.anims[a.id]?.template) && !S.doc.anims[a.id].frames).map(a => a.id), show = fresh.length || mine.length || bad.length || better || pics;
  U.news.classList.toggle("hidden", !show);
  if (!show) { U.news.replaceChildren(); return; }
  const btn = (act, cls, text, onclick) => h("button", { class: `btn sm ${cls}`, "data-act": act, onclick }, text);
  if (bad.length) {
    U.news.replaceChildren(h("div", { class: "callout warn rig-notice", "data-notice": "broken" }, icon("warn", 15),
      h("span", { class: "grow" }, h("b", {}, `${actionNames(bad)}的动作模板在这个人物上出错了`), "，先用站着的样子代替。别的都能照常用；可以自己摆姿势，或者到「分部件」里看看是不是哪块分错了。")));
    return;
  }
  // (first this one: it changes the parts, and with them everything the others are about)
  if (better) {
    U.news.replaceChildren(h("div", { class: "callout rig-notice", "data-notice": "better-cut" }, icon("info", 15),
      h("span", { class: "grow" }, h("b", {}, "自动分部件比以前准了。"), `这个人物是以前分的，没有动它；重新分的话有 ${better.n} 个像素不一样（${better.parts.join("、")}）。`),
      btn("better-go", "primary", "换成新分的", takeBetter), btn("better-no", "ghost", "不用", leaveBetter)));
    return;
  }
  if (pics && !fresh.length && !mine.length) {
    U.news.replaceChildren(h("div", { class: "callout rig-notice", "data-notice": "better-pics" }, icon("info", 15),
      h("span", { class: "grow" }, h("b", {}, "部件图可以做得更完整了。"), "身体后面那条胳膊挡住的地方补全，手臂摆到前面时身后不再露出黑块，腰带垂下来的部分跟着身体。分部件和关节都不变；没有动它，你决定。"),
      btn("pics-go", "primary", "换上新的部件图", takePics), btn("pics-no", "ghost", "不用", leavePics)));
    return;
  }
  U.news.replaceChildren(h("div", { class: "callout rig-notice", "data-notice": "templates" }, icon("info", 15),
    h("span", { class: "grow" },
      h("b", {}, "动作模板更新了。"),
      fresh.length ? `${actionNames(fresh)}你没改过，已经换成新动作。` : null,
      mine.length ? `${actionNames(mine)}你自己改过，没有动。` : null),
    mine.length ? btn("news-redo", "", "改过的也换成新动作…", redoMine) : null,
    btn("news-ok", "primary", "知道了", newsSeen)));
}

/** his own poses → the new template, only after he says so (one step of undo) */
async function redoMine() {
  const s = S, ids = s.news.mine.filter(k => s.doc.anims[k].frames);
  const v = ids.length ? await ask("改过的动作也换成新动作？", [`${actionNames(ids)}里你摆的姿势会全部换掉。后悔了按 Ctrl+Z 就回来。`],
    [{ label: "取消", value: null }, { label: "换掉，用新动作", value: "go", cls: "danger" }]) : "go";
  if (v !== "go" || S !== s) return;
  setPlaying(false);
  edit(d => {
    for (const k of ids) {
      const { v: _, ...a } = d.anims[k], t = animFor(rigNow(), a.template, { weapon: weaponNow() || undefined }), n = framesOf(k).length;
      d.anims[k] = { ...a, frames: null, fps: t.fps, loop: t.loop };
      FXT.framesChanged(k, { count: t.frames.length }, n);
    }
  });
  s.news.mine = [];
  syncNews();
}

/** seen: not said again. Written down at once when nothing else is waiting to be saved */
async function newsSeen() {
  const s = S, quiet = !dirty(), note = s.news.fresh.length || s.news.mine.length;
  for (const k of s.news.mine) if (s.doc.anims[k].frames) s.doc.anims[k].v = K().templateVersion;
  s.news = { fresh: [], mine: [] };
  syncNews();
  if (quiet && note) await save();
  SAVE.touch();
}

/** a line over the editor when the parts don't look like the character */
function noticeBar() {
  if (S.standChanged) return h("div", { class: "callout warn rig-notice", "data-notice": "stand-changed" }, icon("warn", 15),
    h("span", { class: "grow" }, h("b", {}, "站立图换过了"), "，这套部件还是照以前那张切的。"),
    h("button", { class: "btn primary sm", "data-act": "slice", onclick: () => sliceFromStand() }, icon("crop", 13), "照新的图切"));
  if (!badMatch(S.data)) return null;
  return h("div", { class: "callout warn rig-notice", "data-notice": "bad-match" }, icon("warn", 15),
    h("span", { class: "grow" }, h("b", {}, `这套部件和原图只有 ${pct(matchOf(S.data))} 像`), "（AI 部件图画错了），摆什么姿势都不会像他。从站立图切就和原图一模一样，不花钱；你摆过的姿势会留着。"),
    h("button", { class: "btn primary sm", "data-act": "slice", onclick: () => sliceFromStand() }, icon("crop", 13), "改用站立图切"));
}

/** 分部件 was clicked, but these parts came from an AI sheet */
async function askSlice() {
  const v = await ask("这套部件不能涂", [S.standChanged ? "站立图换过了，以前分好的对不上新图。要先照新的图切，才能接着涂。" : "它是从 AI 部件图切的，不在站立图上。要先改成从站立图切，才能在图上涂着分。"],
    [{ label: "取消", value: null }, { label: "改用站立图切（不花钱）", value: "go", cls: "primary" }]);
  if (v === "go" && S) await sliceFromStand();
}

const enterBlurs = e => { if (e.key === "Enter" && !e.isComposing) e.target.blur(); };

function setMode(m) {
  if (S.live) endLive();
  const slice = m === "slice", was = S.mode;
  S.mode = m;
  S.test = 0;
  S.hover = null;
  if (m !== "pose") setPlaying(false);
  fixSelection();
  U.modeSeg.sync();
  U.root.classList.toggle("mode-slice", slice);
  syncBar();
  // the other way round the picture has another size: look at it whole again
  if (slice !== (was === "slice")) S.view.auto = true;
  fitIfAuto();
  changed();
  cancelAnimationFrame(U.prevRaf);
  if (slice) runPreview();
  else markFrame(S.frame);
  syncPlay();
}

/** the buttons over the picture: the ones this mode and this kind of body have */
function syncBar() {
  const m = S.mode, slice = m === "slice", { hands } = K();
  U.body = S.doc.body;
  if (!hands) S.opt.layer = "all";
  for (const [el, on] of [[U.layerSeg.el, !slice && hands], [U.tintBtn, slice], [U.tintBox, slice], [U.onionBtn, m === "pose"], [U.refBtn, m === "joints" && !S.doc.slice], [U.weaponBtn, m === "pose" && hands], [U.fxBtn, m === "pose"], [U.jointsBtn, m !== "joints"], [U.leftSeeBtn, !slice]]) el.classList.toggle("hidden", !on);
}

/** the selected part must be one this mode can show (and one that is still there) */
function fixSelection() {
  const s = S.sel;
  if (S.mode === "slice") { if (!K().info.has(s)) S.sel = s === "grip" || s === "weapon" ? gripNow()?.part || K().root : K().root; return; }
  if (S.mode === "joints" && s === "weapon") S.sel = gripNow() ? "grip" : rootId();
  else if (S.mode === "pose" && s === "grip") S.sel = weaponNow() ? "weapon" : gripNow()?.part || rootId();
  if (S.sel === "grip" || S.sel === "weapon" ? !gripNow() : !partList().some(p => p.id === S.sel)) S.sel = rootId();
}

function setAction(id) {
  if (S.live) endLive();
  S.act = id;
  S.frame = 0;
  S.fxSel = null;
  if (S.mode === "slice") { setPreview(true); changed(); return; }
  if (S.mode !== "pose") { setMode("pose"); return; }
  fitIfAuto();
  changed();
}

function select(id) {
  if (S.sel === id && !S.fxSel) return;
  if (FXT.unselect()) FXT.sync();
  S.sel = id;
  S.test = 0;
  drawParts(); syncPanel(); requestDraw();
}

function selectFrame(i) {
  setPlaying(false);
  S.frame = clamp(i, 0, frameCount() - 1);
  if (S.mode === "slice") { setPreview(false); return; }
  if (S.mode !== "pose") setMode("pose");
  else changed();
}

function syncTop() {
  if (!U) return;
  SAVE.touch();
  syncStrip();
  U.modeSeg.sync();
  U.kind.value = S.doc.body;
  U.undoBtn.disabled = !S.undo.length;
  U.redoBtn.disabled = !S.redo.length;
  if (S.doc.slice && !S.live) { const b = U.modeSeg.el.querySelector('[data-seg="mode:slice"]'), n = unsureNow().length; b.classList.toggle("has-unsure", n > 0); b.title = n ? `有 ${n} 处可能分错了，点进去看看` : "站立图上哪块像素归哪个部件，分错了涂一下"; }
  const a = S.doc.anims[S.act];
  for (const b of ACT.tabs()) {
    b.classList.toggle("on", b.dataset.action === S.act);
    b.classList.toggle("edited", Boolean(S.doc.anims[b.dataset.action]?.frames));
  }
  if (document.activeElement !== U.fps) U.fps.value = a.fps;
  U.loop.checked = a.loop;
}

// ─── part list ─────────────────────────────────────────────────────────────────

/** everything drawn, front to back, the weapon at its place */
const zList = () => [...partList().map(p => ({ id: p.id, z: p.z })), ...(gripNow() ? [{ id: "weapon", z: S.doc.weaponZ - 1e-6 }] : [])].sort((a, b) => b.z - a.z);

function drawParts() {
  const slice = S.mode === "slice";
  if (U.partsKey !== slice) {
    U.partsKey = slice;
    U.partsTitle.replaceChildren(slice ? "涂成哪个部件" : "部件", h("span", { class: "muted xs" }, slice ? "像素" : "拖动改前后"));
    U.zBtns.classList.toggle("hidden", slice);
  }
  if (slice) { drawSliceParts(); return; }
  const top = U.parts.scrollTop, sel = S.fxSel && S.mode === "pose" ? null : S.sel === "grip" ? "weapon" : S.sel;
  const there = new Set(rigOut().parts.map(p => p.id));
  U.parts.replaceChildren(...zList().map(({ id }) => {
    const off = S.hidden.has(id), away = id !== "weapon" && !there.has(id);
    return h("div", { class: `rig-part${id === sel ? " on" : ""}${off || away ? " off" : ""}${id === "weapon" ? " weapon" : ""}`, "data-part": id, onpointerdown: e => dragPart(e, id), ...(away ? { "data-away": "1", title: "这只手拿了素材库的武器，图上画的这件先收起来。武器选「空手」它就回来" } : {}), onclick: () => select(id === "weapon" && S.mode === "joints" ? "grip" : id) },
      h("i", { style: { background: id === "weapon" ? COLORS.grip : sideColor(id) } }),
      h("span", { class: "grow" }, id === "weapon" ? (S.mode === "joints" ? "武器（握点）" : weaponNow() ? `武器：${weaponNow().name}` : "武器（没选）") : away ? `${partName(id).replace("的东西", "的")}（收起）` : partName(id)),
      h("button", { type: "button", title: off ? "现在藏着，点一下显示" : "先藏起来（只影响看，不影响动画）", onclick: e => { e.stopPropagation(); off ? S.hidden.delete(id) : S.hidden.add(id); drawParts(); requestDraw(); } }, icon(off ? "eyeOff" : "eye", 13)));
  }));
  U.parts.scrollTop = top;
  const i = zList().findIndex(x => x.id === sel);
  U.upBtn.disabled = i <= 0;
  U.downBtn.disabled = i < 0 || i >= zList().length - 1;
}

/** a part is taken by its row and put between two others */
function dragPart(e, id) {
  if (e.button || e.target.closest("button")) return;
  const row = e.currentTarget, y0 = e.clientY, ids = zList().map(x => x.id), from = ids.indexOf(id), s = S;
  let to = null;
  const rows = () => [...U.parts.children], clear = () => rows().forEach(x => x.classList.remove("drop-before", "drop-after", "dragging"));
  const move = m => {
    if (S !== s || (to === null && Math.abs(m.clientY - y0) < 5)) return;
    const l = rows(); let k = l.findIndex(x => { const b = x.getBoundingClientRect(); return m.clientY < b.top + b.height / 2; });
    if (k < 0) k = l.length;
    to = k; clear(); row.classList.add("dragging");
    if (k < l.length) l[k].classList.add("drop-before"); else l.at(-1).classList.add("drop-after");
    const b = U.parts.getBoundingClientRect(); if (m.clientY < b.top + 14) U.parts.scrollTop -= 8; else if (m.clientY > b.bottom - 14) U.parts.scrollTop += 8;
  };
  const up = u => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    if (S !== s || to === null) return;
    clear();
    const at = to > from ? to - 1 : to;
    if (u.type === "pointercancel" || at === from) return;
    ids.splice(at, 0, ...ids.splice(from, 1));
    S.sel = id;
    setOrder(ids.reverse());
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
}
/** list: from the back to the front */
const setOrder = list => edit(d => { let n = 0; for (const k of list) { if (k === "weapon") d.weaponZ = n - 0.5; else if (d.slice) d.z[k] = n++; else d.parts.find(p => p.id === k).z = n++; } });

/** swap the selected part with its neighbour; z is counted again from the back (the weapon sits on a half step) */
function moveZ(dir) {
  const id = S.sel === "grip" ? "weapon" : S.sel, list = zList().map(x => x.id).reverse(), i = list.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  setOrder(list);
}

// ─── right panel ───────────────────────────────────────────────────────────────

/** a number box with a label; get() → value, set(v) is one undo step */
function numberRow(label, get, set, { min, max, range = false, title = "", field = "", unit = "", step = 1 } = {}) {
  const inp = h("input", { class: "inp", type: "number", step, min: range ? null : min, max: range ? null : max, "data-field": field, onkeydown: enterBlurs, onchange: () => { const v = +inp.value; if (inp.value !== "" && Number.isFinite(v)) edit(() => set(range ? v : clamp(v, min, max))); sync(); } });
  const bar = range ? h("input", { type: "range", min, max, step: 1, "data-range": field, oninput: () => liveEdit(() => set(+bar.value)), onchange: endLive }) : null;
  const sync = () => {
    const v = round(get(), 10);
    if (document.activeElement !== inp) inp.value = v;
    if (bar) bar.value = v;
  };
  U.syncs.push(sync);
  return h("label", { class: `rig-num${range ? " has-range" : ""}`, title }, h("span", {}, label), bar, inp, unit ? h("span", { class: "muted" }, unit) : null);
}

function syncPanel() {
  const fx = S.mode === "pose" && S.fxSel, key = `${S.doc.body}|` + (fx ? FXT.panelKey() : S.mode === "slice" ? `slice|${S.tool}` : `${S.mode}|${S.sel}|${S.act}|${S.doc.weapon}`);
  if (key !== U.panelKey) {
    const open = U.panel.contains(document.activeElement) ? document.activeElement : null;
    open?.blur();   // a typed number is taken before its box goes away
    U.panelKey = key;
    U.syncs = [];
    U.panel.replaceChildren(...(fx ? FXT.panel() : S.mode === "pose" ? posePanel() : S.mode === "slice" ? slicePanel() : jointPanel()).flat().filter(Boolean));
  }
  U.propsTitle.textContent = fx ? "特效" : S.mode === "pose" ? "姿势" : S.mode === "slice" ? "分部件" : "关节";
  for (const f of U.syncs) f();
}

const FOLD_LS = "pp.rig.fold", folds = () => { try { return JSON.parse(localStorage.getItem(FOLD_LS)) || {}; } catch { return {}; } };
/** a group that can be folded; open or not is remembered by its name, for all characters */
function fold(title, { open = true, note = null } = {}, ...kids) {
  const d = h("details", { class: "rig-group rig-fold", "data-fold": title, open: folds()[title] ?? open }, h("summary", { class: "rig-panel-title" }, icon("chevronDown", 12), h("span", { class: "grow" }, title), note), h("div", { class: "rig-fold-body" }, kids));
  d.addEventListener("toggle", () => { const now = folds(); if ((now[title] ?? open) !== d.open) localStorage.setItem(FOLD_LS, JSON.stringify({ ...now, [title]: d.open })); });
  return d;
}
/** a title in words can be folded, one with more in it is the head of the panel */
const group = (title, ...kids) => (typeof title === "string" ? fold(title, {}, ...kids) : h("div", { class: "rig-group" }, h("div", { class: "rig-panel-title" }, title), kids));
const actBtn = (act, label, title, onclick, cls = "") => h("button", { class: `btn sm ${cls}`, type: "button", "data-act": act, title, onclick }, label);

function posePanel() {
  const id = S.sel, isRoot = id === rootId(), isWeapon = id === "weapon", { stays, fields } = K(), can = f => Boolean(fields[id]?.includes(f));
  const partBox = isWeapon ? null : group([h("span", { title: `绕${jointName(id).replace(/（.*/, "")}转` }, partName(id)), actBtn("reset-part", "摆回站立", can("size") ? "这个部件的角度、位置、大小都归零" : "这个部件的角度和位置都归零", resetPart, "ghost xs")],
    numberRow("角度", () => getRot(id), v => setRot(id, v), { min: -180, max: 180, range: true, field: "angle", unit: "°" }),
    can("size") ? sizeBox(id, isRoot) : null,
    can("shut") ? shutBox(id) : null,
    isRoot ? (stays ? h("label", { class: "check small", title: stays.title }, h("input", { type: "checkbox", checked: S.legsStay, "data-field": "legs-stay", onchange: e => { S.legsStay = e.target.checked; } }), stays.text) : null)
      : h("div", { class: "rig-pair", title: "这个部件连着的地方挪几像素（比如喘气时肩膀往下）" }, h("span", { class: "muted small" }, "挪"),
          numberRow("x", () => getShift(id).x, v => setShift(id, "x", v), { min: -200, max: 200, field: "shift-x" }),
          numberRow("y", () => getShift(id).y, v => setShift(id, "y", v), { min: -200, max: 200, field: "shift-y" })),
    can("bend") ? h("div", { class: "rig-pair", title: "上沿不动，下摆往前（正数）或往后（负数）摆几像素；收窄：下摆拢起来几像素（比如躺下的时候）" }, h("span", { class: "muted small" }, "下摆"),
      numberRow("摆", () => getBend(id).x, v => setBend(id, "x", v), { min: -100, max: 100, field: "bend-x" }),
      numberRow("收窄", () => getBend(id).fold, v => setBend(id, "fold", v), { min: 0, max: 100, field: "bend-fold" })) : null);

  const body = group("整个身体",
    h("div", { class: "rig-pair", title: `也可以直接拖画面上${K().id === "human" ? "腰那里的" : "的"}方块` },
      numberRow("x", () => poseNow().x || 0, v => { ownPose().x = v; }, { min: -500, max: 500, field: "x" }),
      numberRow("y", () => poseNow().y || 0, v => { ownPose().y = v; }, { min: -500, max: 500, field: "y" })),
    h("div", { class: "row nowrap rig-btns" },
      actBtn("ground", K().id === "human" ? "脚踩到地上" : "落到地上", "最低的地方正好踩在地面线上 (G)", groundFrame),
      actBtn("ground-all", K().id === "human" ? "整段都踩" : "整段都落地", "这段动画的每一帧都踩到地面线上", groundAll, "ghost")));

  const sel = h("select", { class: "inp", "data-field": "weapon", onchange: async e => { const v = e.target.value || null, s = S; e.target.blur(); await loadWeapon(v); if (S !== s) return; edit(d => { d.weapon = v; }); if (v && !localStorage.getItem(WEAPON_LS)) localStorage.setItem(WEAPON_LS, v); } },
    h("option", { value: "" }, "空手"), S.data.weapons.map(w => h("option", { value: w.id }, w.name)));
  const behind = h("input", { type: "checkbox", "data-field": "behind", onchange: e => { const v = e.target.checked; edit(() => { const p = ownPose(); if (v) p.weaponBehind = true; else delete p.weaponBehind; }); } });
  const turn = h("div", { class: "muted xs" });
  U.syncs.push(() => {
    sel.value = S.doc.weapon || "";
    behind.checked = Boolean(poseNow().weaponBehind);
    const w = weaponNow(), hand = w && R.handFor(rigNow(), poseNow(), snapOpts());
    const t = hand && HD.weaponTurn(hand, w.aim);
    turn.textContent = !hand ? "" : weaponHidden(S.act) ? "这个动作设成了不显示武器（在「总览与动作」里改）" : `武器图转了 ${t}°${t % 90 === 0 ? "，像素清楚" : t % 45 === 0 ? "，边会有点毛" : "，像素会碎，点「摆正」"}`;
  });
  const weapon = gripNow() ? group("武器",
    sel,
    S.doc.weapon ? numberRow("手腕", () => getRot("weapon"), v => setRot("weapon", v), { min: -180, max: 180, range: true, field: "wrist", unit: "°", title: "0 = 剑顺着前臂（左右翻过来的帧往反方向转）" }) : null,
    ...(S.doc.weapon ? WPN.panel() : []),
    h("div", { class: "row center nowrap rig-btns" },
      h("label", { class: "check small", title: "这一帧把剑画在整个身体后面（比如举到头后面蓄力）" }, behind, "剑在身后"), h("span", { class: "grow" }),
      S.doc.weapon ? actBtn("straighten", "摆正", "把剑转到最近的清楚角度（「后面的帧一起改」开着时后面的帧各转到自己最近的清楚角度；选了几帧时是选中的那几帧）", straighten, "ghost") : null,
      isWeapon ? actBtn("reset-part", "归零", "这一帧手腕归零、回到手上、不翻：剑顺着前臂", resetPart, "ghost") : null),
    turn) : null;
  return [isWeapon ? weapon : partBox, body, isWeapon ? null : weapon, FT.box(),
    h("div", { class: "rig-group" }, h("div", {}, actBtn("reset-frame", "整帧摆回站立的样子", "这一帧所有部件都回到站着的样子", resetFrame)))];
}

/** wider, higher, leaning over: pixels more or less than standing. 体积不变: he changes the height, the width follows */
function sizeBox(id, isRoot) {
  const p = partList().find(q => q.id === id), soft = K().drag[id] === "size";
  return h("div", { class: "stack-sm rig-size" },
    numberRow("高", () => getSize(id).h, v => setSize(id, "h", v), { min: 1 - p.h, max: p.h, range: true, field: "size-h", title: "比站着的时候高（正数）或矮（负数）几像素" }),
    numberRow("宽", () => getSize(id).w, v => setSize(id, "w", v), { min: 1 - p.w, max: p.w, range: true, field: "size-w", title: "比站着的时候宽（正数）或窄（负数）几像素" }),
    soft ? numberRow("歪", () => getSize(id).lean, v => setSize(id, "lean", v), { min: -p.h, max: p.h, range: true, field: "size-lean", title: "顶上往前（正数）或往后（负数）歪几像素，底下不动" }) : null,
    soft ? numberRow("底下圆", () => getSize(id).round, v => setSize(id, "round", v), { min: 0, max: p.h, range: true, field: "size-round", title: "离地的时候底下是圆的：从底往上几像素开始收圆" }) : null,
    soft && isRoot ? h("label", { class: "check small", title: "勾着：改高矮的时候，宽窄自动跟着变，看起来还是那么大一团" }, h("input", { type: "checkbox", checked: S.sameVolume, "data-field": "same-volume", onchange: e => { S.sameVolume = e.target.checked; } }), "体积不变（压扁就变宽）") : null);
}

/** eyes or a mouth: as drawn, closed to a line, or not there */
function shutBox(id) {
  const seg = segmented([[0, "平常"], [1, "闭上", "这一帧画成一条线"], [2, "看不见", "这一帧不画它"]], () => getSize(id).shut, v => edit(() => setSize(id, "shut", v)), "shut");
  U.syncs.push(seg.sync);
  return h("div", { class: "rig-num" }, seg.el);
}

function jointPanel() {
  const id = S.sel, grip = id === "grip", cut = Boolean(S.doc.slice);
  const pt = () => (cut ? jointPoint(id) : grip ? S.doc.grip : S.doc.parts.find(p => p.id === id).pivot) || { x: 0.5, y: 0.5 };
  const out = [cut && !jointOf(id) ? group([h("span", {}, partName(id))], h("div", { class: "muted xs" }, K().id === "human" ? "这块跟着躯干走，转的中心在它上边正中，程序自己定，不用单独调。" : `这块跟着「${partName(K().root)}」走，程序自己定，不用单独调。`)) : group([h("span", {}, grip ? "握点" : `${partName(id)} · ${jointName(id)}`)],
    h("div", { class: "muted xs" }, grip ? "手握住武器的地方。在画面上拖粉色的十字，或者改数字。" : "在画面上拖圆点，或者改数字；图不会动，只是转的中心变了。"),
    h("div", { class: "rig-pair" },
      numberRow("x", () => pt().x, v => setPoint(id, Math.round(v - pt().x), 0), { min: -500 + pt().x % 1, max: 500, field: "joint-x" }),
      numberRow("y", () => pt().y, v => setPoint(id, 0, Math.round(v - pt().y)), { min: -500 + pt().y % 1, max: 500, field: "joint-y" })),
    h("div", { class: "muted xs" }, "方向键每次挪 1 像素。"))];
  if (!grip) {
    const bar = h("input", { type: "range", min: -90, max: 90, step: 1, value: 0, "data-range": "test", oninput: () => { S.test = +bar.value; requestDraw(); }, onchange: () => { S.test = 0; bar.value = 0; bar.blur(); requestDraw(); } });
    out.push(group("转一下试试", bar, h("div", { class: "muted xs" }, "拖着看它绕这个关节转得自不自然，松手就回来，不会改东西。")));
    if (id !== rootId() && !cut) out.push(group("把这块图挪一挪",
      h("div", { class: "row nowrap rig-btns" }, [["◀", -1, 0, "左"], ["▶", 1, 0, "右"], ["▲", 0, -1, "上"], ["▼", 0, 1, "下"]].map(([t, x, y, n]) =>
        h("button", { class: "btn sm grow", type: "button", title: `往${n} 1 像素`, "data-act": `nudge-${n}`, onclick: () => edit(d => { const p = d.parts.find(q => q.id === id); p.at = { x: p.at.x + x, y: p.at.y + y }; }) }, t))),
      h("div", { class: "muted xs" }, "切出来的位置不对时用，连在它下面的部件一起动。")));
  }
  if (!cut) {
    const ghost = h("input", { type: "range", min: 20, max: 100, value: S.opt.ghost, "data-range": "ghost", oninput: () => { S.opt.ghost = +ghost.value; requestDraw(); }, onchange: saveOpts });
    out.push(group("部件画得多实", ghost, h("div", { class: "muted xs" }, "调淡一点，能看到后面垫着的站立图。")));
  } else {
    const same = h("div", { class: "small" });
    U.syncs.push(() => restLine(same));
    out.push(group("和站立图比", same, h("div", {}, actBtn("to-slice", "哪块图分错了？去分部件", "在站立图上涂着改", () => setMode("slice"), "ghost"))));
  }
  out.push(h("div", { class: "callout" }, icon("info", 14), h("span", {}, "没改过的动作会跟着新关节自动重做；自己摆过的帧不动，样子会跟着变一点。")));
  return out;
}

// ─── 分部件: painting which pixel belongs to which part ────────────────────────

const TOOLS = [["brush", "brush", "笔刷", "按住涂 (B)"], ["fill", "bucket", "填充", "点一下，连着的一片都换过来 (G)"], ["pick", "pipette", "吸管", "点一下图，就选中那块的部件 (I)；平时按住 Alt 点也行"], ["joint", "bone", "关节", "拖关节点 (J)"]];
const sliceColor = id => K().info.get(id)?.color || COLORS.mid;

function setTool(t) {
  S.tool = t;
  S.hover = null;
  if (t === "joint" && (!S.jointSel || partOfJoint(S.jointSel) !== S.sel)) S.jointSel = jointOf(S.sel) ? S.sel : null;
  syncPanel(); requestDraw();
}

/** the part list while painting: every part there can be, how many pixels it has */
function drawSliceParts() {
  const n = countsNow(), top = U.parts.scrollTop;
  const list = K().parts.map((p, i) => ({ ...p, n: n[i + 1], z: S.doc.z[p.id] ?? p.z })).sort((a, b) => b.z - a.z);
  // a far arm or leg that can't be seen at all is there too: the program made it from the near one
  const made = new Set((S.live ? S.rig : rigNow()).parts.map(p => p.id));
  const key = list.map(p => `${p.id}${p.n}${made.has(p.id)}`).join() + S.sel;
  if (U.sliceListKey === key && U.parts.firstChild?.dataset.n !== undefined) return;
  U.sliceListKey = key;
  U.parts.replaceChildren(...list.map(p => h("div", { class: `rig-part slice${p.id === S.sel ? " on" : ""}${p.n || made.has(p.id) ? "" : " none"}`, "data-part": p.id, "data-n": p.n, title: p.n ? "" : made.has(p.id) ? "站立图上看不见它，程序照着近侧的做了一个藏在后面" : "现在没有像素归它；选中它去涂就有了", onclick: () => { if (S.tool === "pick") setTool("brush"); if (S.tool === "joint") S.jointSel = jointOf(p.id) ? p.id : null; select(p.id); } },
    h("i", { style: { background: p.color } }), h("span", { class: "grow" }, p.name), h("em", { class: "mono" }, p.n || (made.has(p.id) ? "看不见" : "没有")))));
  U.parts.scrollTop = top;
}

/** "the same as the standing picture" or how far off */
function restLine(el) {
  const n = restDiff();
  el.className = `small ${n ? "warn-text" : "ok-text"}`;
  el.textContent = n ? `站着的时候和站立图差 ${n} 个像素（部件前后顺序改过，挡住了）` : "站着的时候和站立图一模一样";
}

function slicePanel() {
  const tools = h("div", { class: "rig-tools" }, TOOLS.map(([v, ico, label, title]) =>
    h("button", { type: "button", class: S.tool === v ? "on" : "", title, "data-tool": v, onclick: () => setTool(v) }, icon(ico, 15), label)));
  const chip = h("div", { class: "rig-chip" });
  U.syncs.push(() => chip.replaceChildren(h("i", { style: { background: sliceColor(S.sel) } }), S.tool === "pick" ? "点图上的一块，就选中它的部件" : S.tool === "joint" ? h("span", {}, "关节：", h("b", {}, S.jointSel === "grip" ? "握点（拿武器的手）" : S.jointSel ? `${partName(S.jointSel)} · ${jointName(S.jointSel)}` : "点一个圆点")) : h("span", {}, "涂成：", h("b", {}, partName(S.sel)))));
  const size = segmented([[1, "1"], [2, "2"], [3, "3"]], () => S.brush, v => { S.brush = v; requestDraw(); }, "brush");
  const by = segmented([["piece", "一整块", "描边围着的一整块，连它的描边：点一下手，整只手就换过来"], ["part", "同一个部件", "连着的、现在归同一个部件的像素"], ["color", "同一种颜色", "连着的、颜色一样的像素"]], () => S.fillBy, v => { S.fillBy = v; requestDraw(); }, "fill");
  U.syncs.push(size.sync);
  const opts = S.tool === "brush" ? h("div", { class: "rig-num" }, h("span", {}, "笔刷大小"), size.el, h("span", { class: "muted" }, "像素"))
    : S.tool === "fill" ? h("div", { class: "rig-num" }, h("span", {}, "换掉连着的"), by.el)
    : S.tool === "joint" ? h("div", { class: "muted xs" }, "拖圆点，或者用方向键挪 1 像素。图不会动，只是转的中心变了。") : null;
  const title = h("span", {}), same = h("div", {}), warn = h("div", {});
  U.syncs.push(() => {
    title.textContent = `动起来看：${S.data.actions.find(a => a.id === S.act)?.name || ""}`;
    if (S.live) return;   // building the skeleton for every brush step would make the brush lag
    restLine(same);
    const rep = cutNow().report || {}, places = unsureNow(), texts = new Set((rep.unsure || []).map(u => u.text)), other = [S.data.slice?.own ? null : K().note(), ...(rep.warnings || [])].filter(x => x && !texts.has(x));
    const key = [...other, ...places.map(unsureKey)].join("|");
    if (warn.dataset.key === key) return;
    warn.dataset.key = key;
    warn.replaceChildren(...(other.length || places.length ? [h("div", { class: "callout warn rig-cut-warn" }, icon("warn", 13), h("div", {},
      other.map(x => h("div", {}, x)),
      places.map((u, i) => h("div", { class: "rig-unsure", "data-unsure": i, title: "图上黄色虚线圈着的就是这里", onmouseenter: () => { S.lookAt = unsureKey(u); requestDraw(); }, onmouseleave: () => { S.lookAt = null; requestDraw(); } },
        h("span", { class: "grow" }, h("b", {}, `${i + 1} `), u.text), h("button", { class: "btn ghost xs", type: "button", "data-act": "unsure-ok", onclick: () => { setSeen(unsureKey(u)); S.lookAt = null; syncPanel(); syncTop(); requestDraw(); } }, "没错"))),
      places.length ? h("div", { class: "muted xs" }, "左边选对部件，用「填充」点一下圈着的地方就改好了") : null))] : []));
  });
  return [
    h("div", { class: "rig-group" }, h("div", { class: "rig-panel-title" }, title, h("span", { class: "muted xs" }, "下面可以换动作")), U.preview),
    h("div", { class: "rig-group" }, tools, chip, opts),
    h("div", { class: "rig-group" }, h("div", { class: "row center nowrap" }, same, h("span", { class: "grow" }), h("button", { class: "btn sm", type: "button", "data-act": "re-auto", title: "让程序从头再分一遍", onclick: reAuto }, icon("refresh", 13), "重新自动分")), warn)
  ];
}

const sameJoints = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => (!a[k] && !b[k]) || (a[k] && b[k] && Math.abs(a[k].x - b[k].x) < 0.01 && Math.abs(a[k].y - b[k].y) < 0.01));

/** cut by the program again; asks when there is something of his to lose (Ctrl+Z brings it back either way) */
async function reAuto() {
  if (S.live || S.busy) return;
  const s = S, { found, auto, own, moved, painted } = hisCut();
  if (!painted && !moved) { toast("现在就是自动分出来的样子"); return; }
  const v = await ask("重新自动分？", [
    painted ? h("div", { class: "callout warn" }, icon("warn", 14), "你涂过的地方会全部换成程序分的。") : null,
    moved ? "关节你挪过：可以照你的关节重新分，也可以连关节一起重新找。" : null,
    h("div", { class: "muted small" }, "后悔了按 Ctrl+Z 就回来。")
  ].filter(Boolean), [
    { label: "取消", value: null },
    ...(moved ? [{ label: "关节也重新找", value: "all" }, { label: "照我的关节重新分", value: "labels", cls: "primary" }] : [{ label: "重新分", value: "all", cls: "primary" }])
  ]);
  if (!v || S !== s || S.mode !== "slice") return;
  edit(d => { d.slice = v === "all" ? { joints: found, labels: auto } : { ...d.slice, labels: own }; });
}

// ── the moving preview ──

function setPreview(on) {
  S.prevOn = on;
  S.prevDirty = true;
  S.prevT0 = null;
  syncPlay();
}

function runPreview() {
  const page = U;
  let last = 0;
  cancelAnimationFrame(U.prevRaf);
  S.prevT0 = null;
  S.prevDirty = true;
  const tick = now => {
    if (U !== page || S?.mode !== "slice") return;
    page.prevRaf = requestAnimationFrame(tick);
    S.prevT0 ??= now;
    // while the brush is down the poses stay the ones from before (a template is only made again afterwards)
    const a = S.doc.anims[S.act], frames = S.live && S.prevFrames ? S.prevFrames : framesOf(), n = frames.length, t = roundTime((now - S.prevT0) / 1000, a, n);
    const i = !S.prevOn ? clamp(S.frame, 0, n - 1) : frameAt(t, a, n), sec = S.prevOn ? t : i / a.fps, look = FXT.has(S.act) ? FXT.pictureKey(sec) : "";
    if (S.prevOn && FXT.has(S.act)) FXT.tick(t);
    if (i === S.prevShown && look === S.prevLook && !(S.prevDirty && now - last > 70)) return;
    S.prevLook = look;
    if (i !== S.prevShown) markFrame(i, true);
    S.prevShown = i;
    S.prevDirty = false;
    last = now;
    drawPreview(frames[i], sec);
  };
  page.prevRaf = requestAnimationFrame(tick);
}

function drawPreview(pose, sec) {
  const c = U.preview, k = dpr(), W = Math.round(c.clientWidth * k), H = Math.round(c.clientHeight * k), b = U.thumbBox && withFx(U.thumbBox);
  if (!W || !H || !b) return;
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const g = c.getContext("2d"), pic = picture(pose, { weapon: showWeapon() });
  const z = Math.max(1, Math.floor(Math.min((W - 4 * k) / (b.x1 - b.x0), (H - 4 * k) / (b.y1 - b.y0))));
  const ox = Math.round(W / 2 - (b.x0 + b.x1) / 2 * z), oy = Math.round(H / 2 - (b.y0 + b.y1) / 2 * z), gy = oy + (restNow().by + 1) * z;
  g.imageSmoothingEnabled = false;
  g.fillStyle = backColors()[0]; g.fillRect(0, 0, W, H);
  g.fillStyle = backColors()[2]; g.fillRect(0, gy, W, H - gy);
  const fx = layer => { if (!FXT.has(S.act)) return; g.setTransform(z, 0, 0, z, ox, oy); FXT.paint(g, layer, sec); g.setTransform(1, 0, 0, 1, 0, 0); };
  fx("back");
  g.drawImage(pic.canvas, pic.x0 * z + ox, pic.y0 * z + oy, pic.w * z, pic.h * z);
  fx("front");
  g.fillStyle = COLORS.ground; g.fillRect(0, gy, W, Math.max(1, Math.round(k)));
  c.dataset.frame = S.prevShown;
}

// ── drawing ──

/** every part's colour over the standing picture */
function tintCanvas() {
  const str = S.doc.slice.labels, { w, h } = S.stand;
  if (S.tint?.str === str && S.tint.body === S.doc.body) return S.tint.canvas;
  const lab = labelsNow(), px = new Uint8ClampedArray(w * h * 4), rgb = [null, ...K().parts.map(p => [1, 3, 5].map(i => parseInt(p.color.slice(i, i + 2), 16)))];
  for (let i = 0; i < lab.length; i++) if (lab[i]) { const c = rgb[lab[i]]; px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = 255; }
  S.tint = { str, body: S.doc.body, canvas: rgbaToCanvas(px, w, h) };
  return S.tint.canvas;
}

/** outline of the pixels of some cells: on(x, y) */
function cellOutline(g, on, box, color, width) {
  g.beginPath();
  const line = (ax, ay, bx, by) => { const a = toScreen(ax, ay), b = toScreen(bx, by); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); };
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
    if (!on(x, y)) continue;
    if (!on(x - 1, y)) line(x, y, x, y + 1);
    if (!on(x + 1, y)) line(x + 1, y, x + 1, y + 1);
    if (!on(x, y - 1)) line(x, y, x + 1, y);
    if (!on(x, y + 1)) line(x, y + 1, x + 1, y + 1);
  }
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "square";
  g.stroke();
}

/** the joints that can be dragged: the ones of the parts there are, and the grip (while the brush is down: as before the stroke) */
function sliceJoints() {
  const rig = S.live ? S.rig : rigNow(), out = [];
  for (const id of [...Object.keys(K().jointOf), "grip"]) {
    if (id === "grip" ? !rig.grip : !rig.parts.some(p => p.id === id)) continue;
    const p = S.doc.slice.joints[jointOf(id)] || (S.live ? null : jointPoint(id));
    if (p) out.push({ id, x: p.x, y: p.y });
  }
  return out;
}

function drawSlice(g, gy, k) {
  const f = S.stand, lab = labelsNow(), { z, ox, oy } = S.view, hv = S.hover, v = K().label[S.sel], jt = S.tool === "joint";
  const at = (x, y) => (x >= 0 && y >= 0 && x < f.w && y < f.h ? lab[y * f.w + x] : 0);
  g.drawImage(S.standAt.canvas, ox, oy, f.w * z, f.h * z);
  if (S.opt.tintOn) { g.globalAlpha = S.opt.tint / 100; g.drawImage(tintCanvas(), ox, oy, f.w * z, f.h * z); g.globalAlpha = 1; }
  pixelGrid(g, k);
  groundLine(g, gy, k);
  const all = { x0: 0, y0: 0, x1: f.w, y1: f.h };
  cellOutline(g, (x, y) => at(x, y) === v, all, "rgba(10, 12, 17, 0.85)", 4 * k);
  cellOutline(g, (x, y) => at(x, y) === v, all, COLORS.sel, 1.75 * k);

  // places that look wrong: a yellow dashed line around them, with the number of the line on the right
  const odd = unsureNow();
  odd.forEach((u, n) => {
    const set = new Set(u.px), inside = (x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && set.has(y * f.w + x), strong = S.lookAt === unsureKey(u);
    cellOutline(g, inside, all, "rgba(10, 12, 17, 0.85)", 5 * k);
    g.setLineDash([5 * k, 4 * k]);
    cellOutline(g, inside, all, strong ? "#fff" : "#ffd43b", (strong ? 3.5 : 2.5) * k);
    g.setLineDash([]);
    const top = u.px.reduce((a, i) => Math.min(a, i)), q = toScreen(top % f.w, Math.floor(top / f.w)), r = 8 * k;
    g.beginPath(); g.arc(q.x - r, q.y - r, r, 0, 7); g.fillStyle = "#ffd43b"; g.fill();
    g.fillStyle = "#10131a"; g.font = `700 ${11 * k}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n + 1), q.x - r, q.y - r + k); g.textAlign = "start";
  });
  g.canvas.dataset.unsure = odd.length;

  // joints: big while they can be dragged, else only small marks
  const pts = S.opt.joints || jt ? sliceJoints() : [];
  const dot = (p, r, fill, ring) => { const q = toScreen(p.x, p.y); g.beginPath(); g.arc(q.x, q.y, r * k, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 1.5 * k; g.strokeStyle = ring; g.stroke(); };
  for (const p of pts.sort((a, b) => (a.id === S.jointSel) - (b.id === S.jointSel))) {
    const c = p.id === "grip" ? COLORS.grip : sliceColor(p.id), on = jt && p.id === S.jointSel;
    dot(p, jt ? (on ? 8 : 6) : 3, c, on || (jt && hv?.id === p.id) ? "#fff" : "#10131a");
  }
  const named = jt && pts.find(p => p.id === (hv?.kind === "joint" ? hv.id : S.jointSel));
  if (named) tag(g, named, named.id === "grip" ? "握点（拿武器的手）" : `${partName(named.id)} · ${jointName(named.id)}`, k);

  // what a click would change
  if (hv?.kind === "cell" && !S.drag) {
    if (S.tool === "brush" && !hv.pick) {
      const b = brushBox(hv.w);
      cellOutline(g, (x, y) => x >= b.x0 && y >= b.y0 && x < b.x1 && y < b.y1, b, "#10131a", 4 * k);
      cellOutline(g, (x, y) => x >= b.x0 && y >= b.y0 && x < b.x1 && y < b.y1, b, sliceColor(S.sel), 2 * k);
    } else if (S.tool === "fill" && !hv.pick && hv.id) {
      const set = new Set(area(hv.x, hv.y));
      cellOutline(g, (x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && set.has(y * f.w + x), all, "#fff", 2 * k);
    } else if (hv.id) cellOutline(g, (x, y) => at(x, y) === K().label[hv.id], all, "#fff", 2 * k);
  }
  U.ground.className = "rig-ground";
  U.ground.textContent = hv?.kind === "cell" && hv.id ? `鼠标下面：${partName(hv.id)}` : "";
  U.hint.textContent = jt ? (hv?.kind === "joint" ? "拖动改位置" : "拖圆点改关节 · 方向键挪 1 像素 · 拖空白处挪画面 · 滚轮缩放")
    : S.tool === "pick" ? "点图上的一块，选中它的部件"
    : S.tool === "fill" ? `点一片，整片变成「${partName(S.sel)}」 · 按住 Alt 点：选那块的部件 · 滚轮缩放`
    : `按住涂成「${partName(S.sel)}」 · 按住 Alt 点：选那块的部件 · 1 2 3 换笔刷 · 右键拖：挪画面 · 滚轮缩放`;
  // for the browser test: where the picture's corner is, how big a pixel is, the joints
  const css = p => { const q = toScreen(p.x, p.y); return [round(q.x / k, 10), round(q.y / k, 10)]; };
  g.canvas.dataset.points = JSON.stringify({ z: z / k, mode: "slice", origin: css({ x: 0, y: 0 }), ...Object.fromEntries(sliceJoints().map(p => [p.id, css(p)])) });
}

/** a name beside a point */
function tag(g, p, text, k) {
  const q = toScreen(p.x, p.y);
  g.font = `600 ${12 * k}px sans-serif`; g.textBaseline = "middle";
  const w = g.measureText(text).width, x = Math.min(q.x + 13 * k, g.canvas.width - w - 12 * k);
  g.fillStyle = "rgba(10, 12, 17, 0.86)";
  g.fillRect(x - 5 * k, q.y - 10 * k, w + 10 * k, 20 * k);
  g.fillStyle = "#fff";
  g.fillText(text, x, q.y + k);
}

// ── mouse and keys ──

const brushBox = w => { const n = S.brush, x0 = Math.round(w.x - n / 2), y0 = Math.round(w.y - n / 2); return { x0, y0, x1: x0 + n, y1: y0 + n }; };

/** the connected pixels that a fill at (x, y) changes: indexes */
function area(x, y) {
  const { w, h, rgba } = S.stand, lab = labelsNow(), i0 = y * w + x;
  if (!lab[i0]) return [];
  if (S.fillBy === "piece") return K().pieceAt(S.stand, lab, i0, K().label[S.sel]);
  const px = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h), key = S.fillBy === "color" ? px : lab, want = key[i0];
  const seen = new Uint8Array(w * h), out = [i0];
  seen[i0] = 1;
  for (let n = 0; n < out.length; n++) {
    const i = out[n], cx = i % w;
    for (const j of [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < seen.length && !seen[j] && lab[j] && key[j] === want) { seen[j] = 1; out.push(j); }
  }
  return out;
}

/** inside edit() / liveEdit() only: these pixels → the selected part. Empty pixels stay empty; the body keeps its last pixel */
function paint(cells, counts = countsNow()) {
  const lab = labelsNow().slice(), v = K().label[S.sel], root = K().label[K().root];
  let n = 0;
  for (const i of cells) {
    if (!lab[i] || lab[i] === v || (lab[i] === root && counts[root] <= 1)) continue;
    counts[lab[i]]--; counts[v]++;
    lab[i] = v;
    n++;
  }
  if (n) { const had = labelsNow(); S.doc.slice.labels = packLabels(lab); jointsFollow(had, lab); }
  return n;
}

/** joints that go with what was painted (kind.follow), unless he put them somewhere himself */
function jointsFollow(had, lab) {
  const kind = K(), J = S.doc.slice.joints, near = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.01, sl = S.data.slice;
  Object.assign(J, kind.follow(S.stand, had, lab, J, id => {
    if (S.found?.body !== kind.id) S.found = { body: kind.id, joints: kind.guessJoints(S.stand) };
    // (an older automatic cut: its joints are the program's too as long as they are the saved ones)
    return near(J[id], S.found.joints[id]) || (kind.id === S.baseBody && (sl?.v || 1) < kind.cutVersion() && !sl?.own && near(J[id], sl?.joints?.[id]));
  }));
}

/** pixels the brush covers on the way from a to b */
function strokeCells(a, b) {
  const { w, h } = S.stand, steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 2)), out = new Set();
  for (let s = 0; s <= steps; s++) {
    const q = brushBox({ x: a.x + (b.x - a.x) * s / steps, y: a.y + (b.y - a.y) * s / steps });
    for (let y = Math.max(0, q.y0); y < Math.min(h, q.y1); y++) for (let x = Math.max(0, q.x0); x < Math.min(w, q.x1); x++) out.add(y * w + x);
  }
  return [...out];
}

function sliceHover(p, alt) {
  if (S.tool === "joint" && !alt) {
    const near = sliceJoints().map(q => { const s = toScreen(q.x, q.y); return { kind: "joint", id: q.id, d: Math.hypot(s.x - p.x, s.y - p.y) / dpr() }; }).filter(q => q.d <= 12);
    const best = near.find(q => q.id === S.jointSel) || near.sort((a, b) => a.d - b.d)[0];
    if (best) return best;
  }
  const w = toWorld(p), x = Math.floor(w.x), y = Math.floor(w.y), f = S.stand, pad = 3;
  if (w.x < -pad || w.y < -pad || w.x > f.w + pad || w.y > f.h + pad) return null;
  const v = x >= 0 && y >= 0 && x < f.w && y < f.h ? labelsNow()[y * f.w + x] : 0;
  return { kind: "cell", x, y, w, id: v ? K().parts[v - 1].id : null, pick: alt || S.tool === "pick" };
}

/** the part a joint belongs to (the grip sits on the forearm) */
const partOfJoint = id => (id === "grip" ? gripNow()?.part || K().root : id);

/** → false = this is not for a tool, the picture gets moved instead */
function sliceDown(e, p) {
  const t = sliceHover(p, e.altKey);
  S.hover = t;
  if (!t) return false;
  if (t.kind === "joint") {
    S.jointSel = t.id;
    select(partOfJoint(t.id));
    S.drag = { kind: "point", id: t.id, w: toWorld(p), dx: 0, dy: 0 };
  } else if (t.pick) {
    if (!t.id) return false;
    S.drag = { kind: "none" };
    if (S.tool === "pick") setTool("brush");
    select(t.id);
  } else if (S.tool === "joint") return false;
  else if (S.tool === "fill") {
    if (!t.id) return false;
    S.drag = { kind: "none" };
    if (t.id === S.sel && S.fillBy !== "color") { toast(`这块已经是「${partName(t.id)}」了：先在左边选要变成哪个部件`); return true; }
    edit(() => paint(area(t.x, t.y)));
  } else {
    S.prevFrames = framesOf();
    S.drag = { kind: "paint", last: t.w, counts: countsNow() };
    brushTo(t.w);
  }
  requestDraw();
  return true;
}

function brushTo(w) {
  const d = S.drag, cells = strokeCells(d.last, w), lab = labelsNow(), v = K().label[S.sel];
  d.last = w;
  if (cells.some(i => lab[i] && lab[i] !== v)) liveEdit(() => paint(cells, d.counts));
}

function sliceMove(e, p) {
  const d = S.drag;
  if (!d) {
    const t = sliceHover(p, e.altKey), o = S.hover;
    const same = t?.kind === o?.kind && t?.id === o?.id && t?.pick === o?.pick && (t?.kind !== "cell" || JSON.stringify(brushBox(t.w)) === JSON.stringify(brushBox(o.w)));
    S.hover = t;
    U.canvas.style.cursor = !t ? "grab" : t.kind === "joint" ? "move" : S.tool === "joint" && !t.pick ? "grab" : "crosshair";
    if (!same) requestDraw();
    return;
  }
  const w = toWorld(p);
  if (d.kind === "paint") brushTo(w);
  else if (d.kind === "point") {
    const dx = Math.round(w.x - d.w.x), dy = Math.round(w.y - d.w.y);
    if (dx === d.dx && dy === d.dy) return;
    S.prevFrames = null;
    liveEdit(() => setPoint(d.id, dx - d.dx, dy - d.dy));
    d.dx = dx; d.dy = dy;
  }
}

function sliceKeyDown(e, k, mv) {
  const tool = { b: "brush", g: "fill", i: "pick", j: "joint" }[k];
  if (tool) setTool(tool);
  else if (k === "1" || k === "2" || k === "3") { S.brush = +k; if (S.tool !== "brush") setTool("brush"); syncPanel(); requestDraw(); }
  else if (k === "c") U.tintBtn.click();
  else if (mv && S.tool === "joint" && S.jointSel && e.target.type !== "range") { e.preventDefault(); edit(() => setPoint(S.jointSel, mv[0], mv[1])); }
  else return false;
  return true;
}

// ─── changing poses ────────────────────────────────────────────────────────────

const rootId = () => { const l = partList(); return (l.find(p => p.id === K().root && !p.parent) || l.find(p => !p.parent) || l[0]).id; };
const wrap = a => { const v = ((a % 360) + 360) % 360; return v > 180 ? v - 360 : v; };
const getRot = id => wrap(poseNow().rot?.[id] || 0);
const getShift = id => ({ x: poseNow().shift?.[id]?.x || 0, y: poseNow().shift?.[id]?.y || 0 });

/** inside edit() / liveEdit() only */
function setRot(id, v) {
  if (id === "weapon") { WPN.turnTo(v); return; }   // (with 「后面的帧一起改」 the later frames turn as much)
  const p = ownPose(), old = p.rot?.[id] || 0;
  p.rot = p.rot || {};
  const put = (k, a) => { const n = round(wrap(a), 1000); if (n) p.rot[k] = n; else delete p.rot[k]; };
  put(id, v);
  if (id === rootId() && S.legsStay && K().stays) for (const q of K().stays.parts(rigNow())) put(q, (p.rot[q] || 0) - (v - old));
}
function setShift(id, axis, v) {
  const p = ownPose(), s = { x: 0, y: 0, ...(p.shift?.[id] || {}), [axis]: v };
  p.shift = { ...(p.shift || {}), [id]: s };
  if (!s.x && !s.y) delete p.shift[id];
  if (!Object.keys(p.shift).length) delete p.shift;
}
const getBend = id => ({ x: poseNow().bend?.[id]?.x || 0, fold: poseNow().bend?.[id]?.fold || 0 });
function setBend(id, k, v) {
  const p = ownPose(), b = { ...getBend(id), [k]: v }, { [id]: _, ...rest } = p.bend || {};
  if (b.x || b.fold) rest[id] = b;
  if (Object.keys(rest).length) p.bend = rest; else delete p.bend;
}
const getSize = id => Object.fromEntries(SIZE_KEYS.map(k => [k, poseNow().size?.[id]?.[k] || 0]));
/** the same volume with another height: how much wider (in steps of two, so it doesn't jump sideways) */
const widthFor = (p, h) => 2 * Math.round((p.w * p.h / Math.max(1, p.h + h) - p.w) / 2);
function setSize(id, k, v) {
  const p = ownPose(), s = { ...getSize(id), [k]: Math.round(v) }, { [id]: _, ...rest } = p.size || {};
  if (k === "h" && S.sameVolume && K().drag[id] === "size") s.w = widthFor(partList().find(q => q.id === id), s.h);
  const on = Object.entries(s).filter(([, n]) => n);
  if (on.length) rest[id] = Object.fromEntries(on);
  if (Object.keys(rest).length) p.size = rest; else delete p.size;
}
const resetPart = () => edit(() => {
  setRot(S.sel, 0);
  if (S.sel === "weapon") { WPN.setAt(0, 0); WPN.setFlip(false); }   // (with the switch on, the later frames go back as far)
  else { setShift(S.sel, "x", 0); setShift(S.sel, "y", 0); setBend(S.sel, "x", 0); setBend(S.sel, "fold", 0); if (poseNow().size?.[S.sel]) for (const k of SIZE_KEYS.slice().reverse()) setSize(S.sel, k, 0); }
});
const resetFrame = () => edit(() => { ownFrames()[S.frame] = standPose(); });
const groundFrame = () => edit(() => { const f = ownFrames(); f[S.frame] = R.groundPose(rigOut(), f[S.frame]); });
const groundAll = () => edit(() => { const f = ownFrames(); f.forEach((p, i) => { f[i] = R.groundPose(rigOut(), p); }); });
/** every frame it goes to (「后面的帧一起改」, picked frames) to its own nearest clean angle */
function straighten() {
  const w = weaponNow();
  if (!w || !R.handFor(rigNow(), poseNow())) return;
  edit(() => {
    const f = ownFrames();
    for (const i of WPN.targets()) {
      const hand = R.handFor(rigNow(), f[i]);
      if (!hand) continue;
      // (mirrored, the picture turns the other way when the wrist turns)
      const t = HD.weaponTurn(hand, w.aim), n = round(wrap((f[i].rot?.weapon || 0) + wrap(Math.round(t / 90) * 90 - t) * (hand.flip ? -1 : 1)), 1000);
      f[i].rot = f[i].rot || {};
      if (n) f[i].rot.weapon = n; else delete f[i].rot.weapon;
    }
  });
}

/** move a joint (or the grip) by whole pixels; the part's picture stays where it stands */
function setPoint(id, dx, dy) {
  const d = S.doc;
  if (d.slice) {
    const j = jointOf(id) && jointPoint(id), f = S.stand;
    // the joint belongs to the standing picture, so it can't leave it; the parts are made again around it
    if (j) d.slice.joints[jointOf(id)] = { x: clamp(j.x + dx, 0.5, f.w - 0.5), y: clamp(j.y + dy, 0.5, f.h - 0.5) };
    return;
  }
  if (id === "grip") { d.grip = { ...d.grip, x: d.grip.x + dx, y: d.grip.y + dy }; return; }
  const p = d.parts.find(q => q.id === id);
  p.pivot = { x: p.pivot.x + dx, y: p.pivot.y + dy };
  p.at = { x: p.at.x + dx, y: p.at.y + dy };
}

// ─── frames ────────────────────────────────────────────────────────────────────

function insertFrame(copy) {
  setPlaying(false);
  edit(() => { const f = ownFrames(); f.splice(S.frame + 1, 0, copy ? clone(f[S.frame]) : standPose()); FXT.framesChanged(S.act, { insert: S.frame + 1 }, f.length - 1); });
  selectFrame(S.frame + 1);
}
function moveFrame(from, to) {
  if (to < 0 || to >= frameCount() || from === to) return;
  setPlaying(false);
  edit(() => { const f = ownFrames(); f.splice(to, 0, ...f.splice(from, 1)); FXT.framesChanged(S.act, { move: [from, to] }, f.length); });
  selectFrame(to);
}

/** another motion for an action (null = standing, one frame): one step of undo. His effects go along, the ones that hit to where this one hits */
function useMotion(act, tpl) {
  const s = S;
  setPlaying(false);
  edit(d => {
    const { v: _, sv: _s, ...old } = d.anims[act], was = { count: framesOf(act).length, hit: old.frames ? [] : MOT.hitOf(old.template) };
    const t = tpl && animFor(rigNow(), tpl, { weapon: weaponNow() || undefined });
    d.anims[act] = { ...old, template: tpl, frames: null, ...(t ? { fps: t.fps, loop: t.loop } : {}) };
    FXT.motionChanged(act, was, { count: framesOf(act).length, hit: t?.hit || [] });
  });
  s.news.mine = s.news.mine.filter(k => k !== act);
  s.fxSel = null;
  s.frame = 0;
  fitIfAuto();
  changed();
  syncNews();
  // (cutting parts: the preview on the right plays it)
  if (s.mode === "slice") setPreview(true);
  else if (tpl) setPlaying(true);
}

// ─── frame strip ───────────────────────────────────────────────────────────────

const showWeapon = () => S.opt.weapon && !weaponHidden(S.act) && Boolean(weaponNow());
const thumbBox = () => U.thumbBox;
/** the small pictures are lower in a low window (rig.css) */
const thumbH = () => (window.innerHeight <= 780 ? 66 : 84);

function drawThumb(c, pose, b, scale) {
  const W = (b.x1 - b.x0) * scale, H = (b.y1 - b.y0) * scale;
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  // a tall or wide figure (over 84 px) is shown smaller, all of it: the head counts too
  const fit = Math.min(1, thumbH() / H, 190 / W), css = fit < 1 ? [`${Math.round(W * fit)}px`, `${Math.round(H * fit)}px`, "auto"] : ["", "", ""];
  if (c.style.width !== css[0] || c.style.height !== css[1]) [c.style.width, c.style.height, c.style.imageRendering] = css;
  const g = c.getContext("2d"), pic = picture(pose, { weapon: showWeapon() }), by = restNow().by + 1;
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, W, H);
  g.drawImage(pic.canvas, (pic.x0 - b.x0) * scale, (pic.y0 - b.y0) * scale, pic.w * scale, pic.h * scale);
  g.fillStyle = COLORS.ground;
  g.globalAlpha = 0.7;
  g.fillRect(0, (by - b.y0) * scale, W, 1);
  g.globalAlpha = 1;
}

function drawStrip() {
  const frames = framesOf();
  U.thumbBox = boxOf(frames, showWeapon());
  U.thumbBox.y1 = Math.max(U.thumbBox.y1, restNow().by + 3);
  const b = U.thumbBox;
  U.thumbScale = Math.max(1, Math.floor(Math.min(thumbH() / (b.y1 - b.y0), 110 / (b.x1 - b.x0))));
  while (U.thumbs.children.length > frames.length) U.thumbs.lastChild.remove();
  while (U.thumbs.children.length < frames.length) {
    const t = h("div", { class: "rig-thumb", title: "点一下改这一帧；拖动换顺序；按住 Ctrl 或 Shift 点，选几帧；右键更多" }, h("canvas", { class: "px" }), h("span", { class: "mono" }));
    t.addEventListener("pointerdown", onThumbDown);
    t.addEventListener("contextmenu", e => FR.menu([...U.thumbs.children].indexOf(t), e));
    U.thumbs.append(t);
  }
  frames.forEach((p, i) => {
    const t = U.thumbs.children[i];
    t.lastChild.textContent = i + 1;
    drawThumb(t.firstChild, p, b, U.thumbScale);
  });
  markFrame(S.frame, true);
  U.delBtn.disabled = frames.length <= 1;
  U.leftBtn.disabled = S.frame <= 0;
  U.rightBtn.disabled = S.frame >= frames.length - 1;
  FXT.sync();
}

function markFrame(i, scroll = false) {
  for (const list of [U.thumbs, U.fx.cells]) [...list.children].forEach((t, k) => t.classList.toggle("on", k === i));
  [...U.thumbs.children].forEach(FR.mark);
  requestDraw();   // (the line under the canvas says which frames a move goes to)
  const t = U.thumbs.children[i], box = U.scroll;
  if (!scroll || !t) return;
  if (t.offsetLeft < box.scrollLeft) box.scrollLeft = t.offsetLeft - 8;
  else if (t.offsetLeft + t.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = t.offsetLeft + t.offsetWidth - box.clientWidth + 8;
}

/** click = select; drag = another place in the order */
function onThumbDown(e) {
  if (e.button !== 0) return;
  const t = e.currentTarget, from = [...U.thumbs.children].indexOf(t), x0 = e.clientX, page = U;
  let moved = false, to = from;
  t.setPointerCapture(e.pointerId);
  const clear = () => { for (const k of page.thumbs.children) k.classList.remove("dragging", "drop-before", "drop-after"); };
  const move = ev => {
    if (!moved && Math.abs(ev.clientX - x0) < 6) return;
    moved = true;
    const kids = [...page.thumbs.children];
    to = kids.findIndex(k => { const r = k.getBoundingClientRect(); return ev.clientX < r.right; });
    if (to < 0) to = kids.length - 1;
    clear();
    t.classList.add("dragging");
    if (to !== from) kids[to].classList.add(to < from ? "drop-before" : "drop-after");
  };
  const end = ev => {
    t.removeEventListener("pointermove", move);
    t.removeEventListener("pointerup", end);
    t.removeEventListener("pointercancel", end);
    clear();
    if (U !== page) return;
    if (ev.type === "pointerup" && moved && to !== from) FR.move(from, to);
    else FR.click(from, ev);
  };
  t.addEventListener("pointermove", move);
  t.addEventListener("pointerup", end);
  t.addEventListener("pointercancel", end);
}

// ─── play ──────────────────────────────────────────────────────────────────────

/** seconds since the action began. Looping: it just goes on (effects of the last round may still be there). One-shot: the last
 *  frame is held a moment, at least until its effects are over, then again from 0 */
const roundTime = (t, a, n) => (a.loop ? t : t % (n / a.fps + Math.max(0.8, FXT.has(S.act) ? FXT.tail() + 0.25 : 0)));
const frameAt = (t, a, n) => { const i = Math.floor(t * a.fps + 1e-6); return a.loop ? i % n : Math.min(n - 1, i); };

function setPlaying(on) {
  if (!U) return;
  if (!on) { S.playT = null; FXT.stopped(); }
  S.playing = on;
  cancelAnimationFrame(U.playRaf);
  syncPlay();
  if (!on) { S.shown = null; markFrame(S.frame); requestDraw(); return; }
  if (S.mode !== "pose") setMode("pose");
  S.playing = true;
  let t0 = null;
  const tick = now => {
    if (!U || !S?.playing) return;
    t0 ??= now;
    const a = S.doc.anims[S.act], n = frameCount(), t = roundTime((now - t0) / 1000, a, n), i = frameAt(t, a, n);
    S.playT = t;
    if (i !== S.shown) { S.shown = i; markFrame(i, true); requestDraw(); }
    // effects have their own speed
    if (FXT.has(S.act)) { FXT.tick(t); const look = FXT.pictureKey(t); if (look !== S.playLook) { S.playLook = look; requestDraw(); } }
    U.playRaf = requestAnimationFrame(tick);
  };
  U.playRaf = requestAnimationFrame(tick);
}

function syncPlay() {
  const on = S.mode === "slice" ? S.prevOn : S.playing;
  U.playBtn.replaceChildren(icon(on ? "pause" : "play", 12), on ? "停" : "播放");
  U.playBtn.classList.toggle("primary", on);
}
const togglePlay = () => (S.mode === "slice" ? setPreview(!S.prevOn) : setPlaying(!S.playing));

// ─── view: zoom, pan ───────────────────────────────────────────────────────────

const dpr = () => window.devicePixelRatio || 1;
const devicePoint = e => { const r = U.canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * dpr(), y: (e.clientY - r.top) * dpr() }; };
const mirrored = () => S.opt.left && S.mode !== "slice";
/** column the view is mirrored around with 朝左看 */
const axis = () => restNow().ax + 0.5;
const toScreen = (x, y) => ({ x: S.view.ox + (mirrored() ? 2 * axis() - x : x) * S.view.z, y: S.view.oy + y * S.view.z });
const toWorld = p => { const x = (p.x - S.view.ox) / S.view.z; return { x: mirrored() ? 2 * axis() - x : x, y: (p.y - S.view.oy) / S.view.z }; };

/** feet row; with a cut it is the picture's own last row (no need to build the skeleton while painting) */
const feetRow = () => (S.mode === "slice" ? S.stand.h - 1 : restNow().by);

/** a box with the effects of this action around it (when they are shown) */
function withFx(b) {
  const f = S.opt.fx && S.mode !== "joints" && FXT.has(S.act) ? FXT.box() : null;
  return f ? { x0: Math.min(b.x0, f.x0), y0: Math.min(b.y0, f.y0), x1: Math.max(b.x1, f.x1), y1: Math.max(b.y1, f.y1) } : b;
}

function fitIfAuto() {
  if (!U || !S.view.auto || S.drag) return;
  const W = Math.round(U.stage.clientWidth * dpr()), H = Math.round(U.stage.clientHeight * dpr());
  if (!W || !H) return;
  const own = S.mode === "pose" ? boxOf(framesOf(), showWeapon()) : null, b = own ? withFx(own) : S.mode === "slice" ? { x0: 0, y0: 0, x1: S.stand.w, y1: S.stand.h } : boxOf([{}], false);
  let { x0, x1 } = b;
  const y0 = b.y0, y1 = Math.max(b.y1, feetRow() + 3), pad = 20 * dpr(), padY = 12 * dpr();
  if (mirrored()) [x0, x1] = [2 * axis() - x1, 2 * axis() - x0];
  const zoomFor = (w, h2) => clamp(Math.floor(Math.min((W - pad * 2) / w, (H - padY * 2) / h2)), 1, MAX_ZOOM), all = zoomFor(x1 - x0, y1 - y0);
  // a huge effect makes him at most half as big; what doesn't fit then is said under the canvas
  const alone = own && b !== own ? Math.ceil(zoomFor(own.x1 - own.x0, Math.max(own.y1, feetRow() + 3) - own.y0) / 2) : 0;
  let z = Math.max(all, alone), low = false;
  // a small window: one step bigger when he himself fits and only the tip of a raised sword doesn't
  if (own && b === own && all < 3) { const up = all + 1, room = (H - 8 * dpr()) / up, one = boxOf([{}], false); if (room >= 0.8 * (y1 - y0) && room >= y1 - one.y0 + 2 && (W - pad) / up >= x1 - x0) { z = up; low = true; } }
  let mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  if (low) my = y1 + 2 - (H / z) / 2;
  else if (z > all) {
    const [a0, a1] = mirrored() ? [2 * axis() - own.x1, 2 * axis() - own.x0] : [own.x0, own.x1], into = (m, lo, hi, room) => (hi - lo > room ? (lo + hi) / 2 : clamp(m, hi - room / 2, lo + room / 2));
    mx = into(mx, a0, a1, (W - pad * 2) / z); my = into(my, own.y0, Math.max(own.y1, feetRow() + 3), (H - padY * 2) / z);
  }
  Object.assign(S.view, { z, ox: Math.round(W / 2 - mx * z), oy: Math.round(H / 2 - my * z), cut: z > all && !low });
}

function zoomBy(d, at) {
  const v = S.view, p = at || { x: U.canvas.width / 2, y: U.canvas.height / 2 };
  const z = clamp(v.z + d * Math.max(1, Math.round(v.z / 10)), 1, MAX_ZOOM);
  v.ox = Math.round(p.x - (p.x - v.ox) / v.z * z);
  v.oy = Math.round(p.y - (p.y - v.oy) / v.z * z);
  v.z = z;
  v.auto = false;
  requestDraw();
}

// ─── drawing ───────────────────────────────────────────────────────────────────

function requestDraw() {
  if (!U || U.raf) return;
  const page = U;
  U.raf = requestAnimationFrame(() => { page.raf = 0; if (U === page && S?.doc) draw(); });
}

/** the pose on the big canvas */
const viewPose = () => (S.mode === "joints" ? { rot: S.test && S.sel !== "grip" ? { [S.sel]: S.test } : {} } : S.playing && S.shown !== null ? framesOf()[Math.min(S.shown, frameCount() - 1)] : poseNow());

/** joints, grip, the turning knob of the selected part: world points of the current view */
function handles(pose) {
  const rig = rigOut(), pl = R.posePlacements(rig, pose), out = { joints: [], grip: null, knob: null, list: pl.list, map: pl.map };
  for (const p of partList()) { const q = pl.map.get(p.id); if (q && (S.mode !== "joints" || !S.doc.slice || jointOf(p.id))) out.joints.push({ id: p.id, x: q.P.x, y: q.P.y, angle: q.angle, parent: p.parent }); }
  const hand = R.handFor(rig, pose, snapOpts());
  if (hand) out.grip = handAt(hand, restNow());
  if (S.mode === "pose" && !S.fxSel) {
    const far = 14 * dpr() / S.view.z;   // the knob sits a little outside the part
    if (S.sel === "weapon") {
      const w = weaponNow();
      // (where it points: mirrored it points the other way; as far out as it is big, clear of the frame's corners)
      if (w && out.grip && showWeapon()) out.knob = knobAt(out.grip, out.grip.flip ? 180 + out.grip.angle : out.grip.angle, w.reach * (out.grip.scale || 1) + far * 2);
    } else {
      const j = out.joints.find(k => k.id === S.sel), q = pl.map.get(S.sel);
      // a soft body has its knob over the middle of its top: up and down = higher and flatter, sideways = leaning
      if (j && K().drag[S.sel] === "size") out.knob = { x: j.x + getLean(pose, S.sel), y: q.y - far, from: j };
      else if (j) { const r = reachOf(S.sel); out.knob = knobAt(j, r.dir + j.angle, r.len + far); }
    }
  }
  return out;
}
const getLean = (pose, id) => pose.size?.[id]?.lean || 0;
const knobAt = (p, deg, len) => ({ x: p.x + Math.cos(deg * Math.PI / 180) * len, y: p.y + Math.sin(deg * Math.PI / 180) * len, from: p });

/** direction and length of a part at rest, from its joint */
function reachOf(id) {
  const rig = rigNow();
  if (S.reach.has(id)) return S.reach.get(id);
  const p = rig.parts.find(q => q.id === id);
  let r;
  // the body and the head point up; the body's knob goes above the head
  if (id === rootId()) r = { dir: -90, len: p.at.y - S.rest.box.y0 };
  else {
    const dir = id === "head" && K().id === "human" ? -90 : R.restDirection(rig, id), c = Math.cos(dir * Math.PI / 180), s = Math.sin(dir * Math.PI / 180);
    let len = 0;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) len = Math.max(len, (x + 0.5 - p.pivot.x) * c + (y + 0.5 - p.pivot.y) * s);
    r = { dir, len };
  }
  S.reach.set(id, r);
  return r;
}

function draw() {
  const cv = U.canvas, k = dpr(), W = Math.max(1, Math.round(U.stage.clientWidth * k)), H = Math.max(1, Math.round(U.stage.clientHeight * k));
  if (cv.width !== W) cv.width = W;
  if (cv.height !== H) cv.height = H;
  const g = cv.getContext("2d"), { z, ox, oy } = S.view, opt = S.opt;
  const art = () => g.setTransform(mirrored() ? -z : z, 0, 0, z, ox + (mirrored() ? 2 * axis() * z : 0), oy);
  const flat = () => g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = false;
  flat();
  const [paper, square, floor] = backColors();
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);
  // checker of 8 art pixels
  g.fillStyle = square;
  const s = 8 * z, cx = Math.floor(-ox / s), cy = Math.floor(-oy / s);
  for (let j = cy; j * s + oy < H; j++) for (let i = cx; i * s + ox < W; i++) if ((i + j) & 1) g.fillRect(i * s + ox, j * s + oy, s, s);
  const gy = oy + (feetRow() + 1) * z;
  g.fillStyle = floor;
  g.fillRect(0, gy, W, H - gy);
  U.zoomTag.textContent = `${z} 倍`;
  if (S.mode === "slice") { drawSlice(g, gy, k); return; }

  const rest = restNow(), pose = viewPose(), joints = S.mode === "joints";
  art();
  if (joints && opt.ref) { g.globalAlpha = 0.55; g.drawImage(S.standAt.canvas, S.standAt.x, S.standAt.y); g.globalAlpha = 1; }
  if (!joints && opt.onion && !S.playing && frameCount() > 1) {
    const i = S.frame > 0 ? S.frame - 1 : S.doc.anims[S.act].loop ? frameCount() - 1 : -1;
    if (i >= 0) { const p = picture(framesOf()[i], { weapon: showWeapon() }); g.globalAlpha = 0.34; g.drawImage(tinted(p.canvas, "rgba(90, 150, 255, 0.6)"), p.x0, p.y0); g.globalAlpha = 1; }
  }
  const pic = picture(pose, { layer: opt.layer, weapon: !joints && showWeapon(), hidden: S.hidden.size ? S.hidden : null });
  const fx = !joints && fxShown();
  if (fx) FXT.paint(g, "back", FXT.now());
  if (joints) g.globalAlpha = opt.ghost / 100;
  g.drawImage(pic.canvas, pic.x0, pic.y0);
  g.globalAlpha = 1;
  // what is below the ground shows red
  const hh = handles(pose), low = Math.max(...hh.list.map(p => p.y + p.spr.h)) - 1 - rest.by;
  const under = rest.by + 1 - pic.y0;
  if (!joints && under < pic.h) g.drawImage(tinted(pic.canvas, "rgba(255, 60, 60, 0.6)"), 0, under, pic.w, pic.h - under, pic.x0, rest.by + 1, pic.w, pic.h - under);
  if (fx) { FXT.paint(g, "front", FXT.now()); FXT.drawGhost(g); }
  flat();
  if (joints) pixelGrid(g, k);
  groundLine(g, gy, k);   // over the character, so sunk feet show

  if (!S.playing) { if (joints || !S.fxSel) drawOverlay(g, hh, pic, k); else if (fx) FXT.drawOverlay(g, k); }
  if (!joints) WPN.drawOverlay(g, k); else delete cv.dataset.weaponGrips;
  if (!joints) {
    U.ground.className = `rig-ground${low > 0 ? " bad" : low < 0 ? " air" : ""}`;
    U.ground.textContent = (low > 0 ? `陷进地里 ${low} 像素` : low < 0 ? `离地 ${-low} 像素` : "正好踩在地上") + (pic.bladeLow > 0 ? ` · 武器戳进地里 ${pic.bladeLow} 像素` : "");
  } else U.ground.textContent = "";
  const hv = S.hover;
  U.hint.textContent = S.playing ? "正在播放，点画面或按空格停下来"
    : !joints && hv?.kind !== "fx" && WPN.hint(hv) ? WPN.hint(hv)
    : !joints && FXT.hint(hv) ? FXT.hint(hv)
    : hv?.kind === "root" ? "拖这个方块：挪整个身体"
    : hv && !joints && hv.kind !== "joint" && K().drag[hv.id] === "size" ? `拖${hv.kind === "knob" ? "这个圆圈" : partName(hv.id)}：往上拉高、往下压扁，往两边就歪过去`
    : hv?.kind === "knob" ? `拖这个圆圈：转${partName(S.sel)}`
    : hv?.kind === "joint" || hv?.kind === "grip" ? `${hv.kind === "grip" ? "握点" : `${partName(hv.id)} · ${jointName(hv.id)}`}：拖动改位置`
    : hv?.kind === "part" ? (joints ? `${partName(hv.id)}：点一下选中` : hv.id === "weapon" ? "武器：拖动挪开手的位置，选中后拖四个角放大缩小、拖圆圈转" : `${partName(hv.id)}：拖动来转（按住 Shift 每次 15°）`)
    : joints ? "拖圆点改关节 · 方向键挪 1 像素 · 拖空白处挪画面 · 滚轮缩放" : K().drag[K().root] === "size" ? "拖身体压扁、拉高 · 拖底下的方块挪整个身体 · 拖空白处挪画面 · 滚轮缩放 · ← → 换帧" : "拖部件转动 · 拖腰上的方块挪整个人 · 拖空白处挪画面 · 滚轮缩放 · ← → 换帧";
  // screen positions for the browser test (page coordinates are these + the canvas corner)
  const css = p => { const q = toScreen(p.x, p.y); return [round(q.x / k, 10), round(q.y / k, 10)]; };
  cv.dataset.points = JSON.stringify({ z, frame: S.frame, low, ...Object.fromEntries(hh.joints.map(j => [j.id, css(j)])), ...(hh.grip ? { grip: css(hh.grip) } : {}), ...(hh.knob ? { knob: css(hh.knob) } : {}), ...(fx && FXT.handle() ? { fx: css(FXT.handle()) } : {}) });
}

/** a thin line between the art pixels, when they are big enough */
function pixelGrid(g, k) {
  const { z, ox, oy } = S.view, W = g.canvas.width, H = g.canvas.height;
  if (z < 8 * k) return;
  g.strokeStyle = "rgba(255, 255, 255, 0.05)"; g.lineWidth = 1;
  g.beginPath();
  for (let x = ((ox % z) + z) % z; x < W; x += z) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
  for (let y = ((oy % z) + z) % z; y < H; y += z) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
  g.stroke();
}

function groundLine(g, gy, k) {
  g.fillStyle = COLORS.ground;
  g.fillRect(0, gy - Math.round(k / 2), g.canvas.width, Math.max(1, Math.round(1.5 * k)));
  g.font = `${11 * k}px sans-serif`;
  g.textBaseline = "top";
  g.fillText("地面", 8 * k, gy + 4 * k);
}

/** edges of a picture's opaque pixels, as screen lines */
function outline(g, rgba, w, h, x0, y0, color, width) {
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] >= 128;
  g.beginPath();
  const line = (ax, ay, bx, by) => { const a = toScreen(x0 + ax, y0 + ay), b = toScreen(x0 + bx, y0 + by); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(x, y)) continue;
    if (!on(x - 1, y)) line(x, y, x, y + 1);
    if (!on(x + 1, y)) line(x + 1, y, x + 1, y + 1);
    if (!on(x, y - 1)) line(x, y, x + 1, y);
    if (!on(x, y + 1)) line(x, y + 1, x + 1, y + 1);
  }
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "square";
  g.stroke();
}

function drawOverlay(g, hh, pic, k) {
  const joints = S.mode === "joints", sel = S.sel, hv = S.hover, dragging = S.drag?.moved;
  const shape = (id, color, width) => {
    if (id === "weapon") { if (pic.blade) outline(g, pic.blade, pic.w, pic.h, pic.x0, pic.y0, color, width); return; }
    const p = hh.map.get(id);
    if (p?.spr.w) outline(g, p.spr.rgba, p.spr.w, p.spr.h, p.x, p.y, color, width);
  };
  if (hv?.kind === "part" && hv.id !== sel && !dragging) shape(hv.id, "rgba(255, 255, 255, 0.55)", k);
  if (sel !== "grip" && !dragging) shape(sel, COLORS.sel, 1.5 * k);

  const dot = (p, r, fill, ring = "#10131a", lw = 1.5) => { const q = toScreen(p.x, p.y); g.beginPath(); g.arc(q.x, q.y, r * k, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = lw * k; g.strokeStyle = ring; g.stroke(); };
  const label = (p, text) => tag(g, p, text, k);
  if (S.opt.joints || joints) {
    g.lineCap = "round";
    for (const j of hh.joints) {
      const par = hh.joints.find(q => q.id === j.parent);
      if (!par || j.id === "cape" || j.id === "skirt" || K().drag[par.id] === "size") continue;
      const a = toScreen(par.x, par.y), b = toScreen(j.x, j.y);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
      g.strokeStyle = "rgba(10, 12, 17, 0.6)"; g.lineWidth = 4 * k; g.stroke();
      g.strokeStyle = sideColor(j.id); g.globalAlpha = 0.75; g.lineWidth = 1.5 * k; g.stroke(); g.globalAlpha = 1;
    }
    // far joints first, so the near ones lie on top; the selected one last
    const order = hh.joints.slice().sort((a, b) => (a.id === sel) - (b.id === sel) || /_front/.test(a.id) - /_front/.test(b.id));
    for (const j of order) {
      if (!joints && j.id === rootId()) continue;
      dot(j, joints ? (j.id === sel ? 7 : 5) : j.id === sel ? 4.5 : 3, j.id === sel ? COLORS.sel : sideColor(j.id), joints && hv?.id === j.id && hv.kind === "joint" ? "#fff" : "#10131a");
    }
  }
  if (hh.grip && (joints || S.sel === "weapon")) {
    const q = toScreen(hh.grip.x, hh.grip.y), r = (joints && sel === "grip" ? 9 : 6) * k;
    for (const [lw, c] of [[5, "rgba(10, 12, 17, 0.8)"], [2, sel === "grip" ? COLORS.sel : COLORS.grip]]) {
      g.beginPath(); g.moveTo(q.x - r, q.y); g.lineTo(q.x + r, q.y); g.moveTo(q.x, q.y - r); g.lineTo(q.x, q.y + r);
      g.lineWidth = lw * k; g.strokeStyle = c; g.stroke();
    }
  }
  if (!joints) {
    // turning knob of the selected part
    if (hh.knob) {
      const a = toScreen(hh.knob.from.x, hh.knob.from.y), b = toScreen(hh.knob.x, hh.knob.y);
      g.setLineDash([4 * k, 4 * k]);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.strokeStyle = COLORS.sel; g.lineWidth = k; g.stroke();
      g.setLineDash([]);
      dot(hh.knob, 6.5, hv?.kind === "knob" || S.drag?.kind === "rotate" || S.drag?.kind === "size" ? COLORS.sel : "#1b202b", COLORS.sel, 2);
      if (S.drag?.kind === "rotate" && dragging) label(hh.knob, sel === "weapon" ? `手腕 ${round(getRot(sel))}°` : `${round(getRot(sel))}°`);
      if (S.drag?.kind === "size" && dragging) { const s = getSize(sel), n = v => (v > 0 ? `+${v}` : String(v)); label(hh.knob, `高 ${n(s.h)}　宽 ${n(s.w)}　歪 ${n(s.lean)}`); }
    }
    // the root: a square that moves the whole body
    const root = hh.joints.find(j => j.id === rootId());
    if (root) {
      const q = toScreen(root.x, root.y), r = 6 * k, hot = hv?.kind === "root" || S.drag?.kind === "root";
      g.fillStyle = hot ? "#fff" : COLORS.mid; g.strokeStyle = "#10131a"; g.lineWidth = 1.5 * k;
      g.fillRect(q.x - r, q.y - r, r * 2, r * 2); g.strokeRect(q.x - r, q.y - r, r * 2, r * 2);
      g.beginPath(); g.moveTo(q.x - r + 2 * k, q.y); g.lineTo(q.x + r - 2 * k, q.y); g.moveTo(q.x, q.y - r + 2 * k); g.lineTo(q.x, q.y + r - 2 * k); g.stroke();
      if (S.drag?.kind === "root" && dragging) label(root, `x ${poseNow().x || 0}　y ${poseNow().y || 0}`);
    }
  } else {
    const id = hv?.kind === "joint" || hv?.kind === "grip" ? hv.id : sel, p = id === "grip" ? hh.grip : hh.joints.find(j => j.id === id);
    if (p && !S.test) label(p, id === "grip" ? "握点" : `${partName(id)} · ${jointName(id)}`);
  }
}

// ─── mouse ─────────────────────────────────────────────────────────────────────

/** what is under a canvas point: { kind: "root" | "knob" | "joint" | "grip" | "part", id } or null */
function hit(p) {
  const fx = S.mode === "pose" && fxShown(), mine = fx && FXT.hit(p, false);
  if (mine) return mine;
  const pose = viewPose(), hh = handles(pose), k = dpr(), dist = q => { const s = toScreen(q.x, q.y); return Math.hypot(s.x - p.x, s.y - p.y) / k; };
  if (S.mode === "joints") {
    const pts = [...hh.joints.map(j => ({ kind: "joint", id: j.id, d: dist(j) })), ...(hh.grip ? [{ kind: "grip", id: "grip", d: dist(hh.grip) }] : [])].filter(q => q.d <= 11);
    // joints that lie on each other: the selected one wins, else the nearest
    const best = pts.find(q => q.id === S.sel) || pts.sort((a, b) => a.d - b.d)[0];
    if (best) return best;
  } else if (!S.fxSel) {
    const corner = WPN.hit(p);
    if (corner && !(hh.knob && dist(hh.knob) < corner.d)) return corner;
    if (hh.knob && dist(hh.knob) <= 10) return { kind: "knob", id: S.sel };
    const root = hh.joints.find(j => j.id === rootId());
    if (root && dist(root) <= 9) return { kind: "root", id: rootId() };
  }
  // the front-most picture under the mouse (a pixel of slack around thin parts)
  const w = toWorld(p), wz = S.doc.weaponZ, behind = Boolean(pose.weaponBehind);
  const order = hh.list.slice().reverse().filter(q => !S.hidden.has(q.id) && (S.opt.layer === "all" || (S.opt.layer === "back") === (!behind && q.z < wz)));
  const blade = S.mode === "pose" && S.opt.layer === "all" && showWeapon() && !S.hidden.has("weapon") ? picture(pose, { weapon: true, hidden: S.hidden.size ? S.hidden : null }) : null;
  const solid = (rgba, W, H, x, y) => x >= 0 && y >= 0 && x < W && y < H && rgba[(y * W + x) * 4 + 3] >= 128;
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const X = Math.floor(w.x) + dx, Y = Math.floor(w.y) + dy;
    const onBlade = blade?.blade && solid(blade.blade, blade.w, blade.h, X - blade.x0, Y - blade.y0);
    for (const q of order) {
      if (onBlade && !behind && q.z < wz) return { kind: "part", id: "weapon" };
      if (solid(q.spr.rgba, q.spr.w, q.spr.h, X - q.x, Y - q.y)) return { kind: "part", id: q.id };
    }
    if (onBlade) return { kind: "part", id: "weapon" };
  }
  if (S.mode === "pose" && WPN.inside(p)) return { kind: "part", id: "weapon" };
  return fx ? FXT.hit(p, true) : null;
}

/** effects are drawn on the big canvas (not while only one layer of the body is looked at) */
const fxShown = () => S.opt.fx && S.opt.layer === "all" && FXT.has(S.act);

const angleTo = (c, p) => Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI;

function onDown(e) {
  if (S.drag || S.busy) return;
  document.activeElement?.blur?.();   // a number being typed is taken first
  const p = devicePoint(e);
  U.canvas.setPointerCapture(e.pointerId);
  const pan = () => { S.drag = { kind: "pan", p, ox: S.view.ox, oy: S.view.oy }; U.canvas.style.cursor = "grabbing"; };
  if (e.button !== 0) { pan(); return; }
  if (S.mode === "slice") { if (!sliceDown(e, p)) pan(); return; }
  if (S.playing) { if (S.shown !== null) S.frame = S.shown; setPlaying(false); changed(); return; }
  const t = hit(p), w = toWorld(p);
  if (!t) { pan(); return; }
  if (t.kind === "fx") FXT.down(t, w, p);
  else if (t.kind === "wsize") WPN.down(t, w, p);
  else if (t.kind === "part" && t.id === "weapon" && S.mode === "pose") { select("weapon"); WPN.down(t, w, p); }
  else if (t.kind === "root") S.drag = { kind: "root", w, x: poseNow().x || 0, y: poseNow().y || 0 };
  else if (t.kind === "joint" || t.kind === "grip") { select(t.id); S.drag = { kind: "point", id: t.id, w, dx: 0, dy: 0 }; }
  else {
    select(t.kind === "knob" ? S.sel : S.mode === "joints" && t.id === "weapon" ? "grip" : t.id);
    if (S.mode !== "pose") { S.drag = { kind: "none" }; return; }
    if (K().drag[S.sel] === "size") { const s = getSize(S.sel); S.drag = { kind: "size", w, h: s.h, lean: s.lean, px: p }; requestDraw(); return; }
    const hh = handles(poseNow()), c = S.sel === "weapon" ? hh.grip : hh.joints.find(j => j.id === S.sel);
    S.drag = { kind: "rotate", c: { x: c.x, y: c.y }, last: null, sum: 0, start: getRot(S.sel), px: p, sign: S.sel === "weapon" && poseNow().weaponFlip ? -1 : 1 };
    turnTo(w);
  }
  requestDraw();
}

/** follow the mouse around the joint; right on the joint the direction means nothing, so it is skipped */
function turnTo(w) {
  const d = S.drag;
  if (Math.hypot(w.x - d.c.x, w.y - d.c.y) < 1.5) return false;
  const a = angleTo(d.c, w);
  if (d.last !== null) d.sum += wrap(a - d.last);
  d.last = a;
  return true;
}

function onMove(e) {
  const p = devicePoint(e), d = S.drag;
  if (S.mode === "slice" && d?.kind !== "pan") { sliceMove(e, p); return; }
  if (!d) {
    const t = S.playing ? null : hit(p), same = t?.kind === S.hover?.kind && t?.id === S.hover?.id && t?.grip === S.hover?.grip;
    S.hover = t;
    U.canvas.style.cursor = S.playing ? "pointer" : !t ? "grab" : t.cursor ? t.cursor : t.kind === "root" || t.kind === "joint" || t.kind === "grip" || t.kind === "fx" || (t.kind === "part" && t.id === "weapon" && S.mode === "pose") ? "move" : "pointer";
    if (!same) requestDraw();
    return;
  }
  if (d.kind === "pan") { S.view.ox = Math.round(d.ox + p.x - d.p.x); S.view.oy = Math.round(d.oy + p.y - d.p.y); S.view.auto = false; requestDraw(); return; }
  const w = toWorld(p);
  if (d.kind === "fx") FXT.drag(w, p, e.shiftKey);
  else if (d.kind === "wmove" || d.kind === "wsize") WPN.drag(w, p, e.shiftKey);
  else if (d.kind === "root") {
    const x = d.x + Math.round(w.x - d.w.x), y = d.y + Math.round(w.y - d.w.y);
    if (x === (poseNow().x || 0) && y === (poseNow().y || 0)) return;
    d.moved = true;
    liveEdit(() => { Object.assign(ownPose(), { x, y }); });
  } else if (d.kind === "point") {
    const dx = Math.round(w.x - d.w.x), dy = Math.round(w.y - d.w.y);
    if (dx === d.dx && dy === d.dy) return;
    d.moved = true;
    liveEdit(() => setPoint(d.id, dx - d.dx, dy - d.dy));
    d.dx = dx; d.dy = dy;
  } else if (d.kind === "size") {
    if (!d.moved && Math.hypot(p.x - d.px.x, p.y - d.px.y) < 3 * dpr()) return;
    const q = partList().find(k => k.id === S.sel), s = getSize(S.sel), v = { h: clamp(d.h - Math.round(w.y - d.w.y), Math.min(0, 3 - q.h), q.h), lean: clamp(d.lean + Math.round(w.x - d.w.x), -q.h, q.h) };
    if (v.h === s.h && v.lean === s.lean) return;
    d.moved = true;
    liveEdit(() => { setSize(S.sel, "lean", v.lean); setSize(S.sel, "h", v.h); });
  } else if (d.kind === "rotate") {
    if (!d.moved && Math.hypot(p.x - d.px.x, p.y - d.px.y) < 3 * dpr()) return;   // a click is not a turn
    if (!turnTo(w)) return;
    d.moved = true;
    let v = d.start + d.sum * d.sign;
    v = wrap(e.shiftKey ? Math.round(v / 15) * 15 : Math.round(v));
    if (v !== getRot(S.sel)) liveEdit(() => setRot(S.sel, v)); else requestDraw();
  }
}

function onUp(e) {
  const d = S.drag;
  if (!d) return;
  S.drag = null;
  U.canvas.style.cursor = "";
  if (S.live) { if (e.type === "pointercancel") cancelLive(); else endLive(); }
  S.hover = S.mode === "slice" ? sliceHover(devicePoint(e), e.altKey) : hit(devicePoint(e));
  requestDraw();
}

// ─── keys ──────────────────────────────────────────────────────────────────────

const isTyping = t => Boolean(t?.closest?.("textarea, select, [contenteditable], input:not([type=checkbox]):not([type=range]):not([type=button])"));

function onKey(e) {
  if (!U || !S?.doc || e.isComposing || document.querySelector(".modal-mask, .rig-busy")) return;
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (isTyping(e.target)) {
    // keys belong to the box; only the browser's own "save page" window is kept away
    if (ctrl && k === "s") { e.preventDefault(); if (!e.repeat) SAVE.now(); }
    return;
  }
  if (S.drag) { if (k === "escape") { e.preventDefault(); S.drag = null; cancelLive(); requestDraw(); } return; }
  if (ctrl) {
    if (e.altKey) return;
    if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === "y") { e.preventDefault(); redo(); }
    else if (k === "s") { e.preventDefault(); if (!e.repeat) SAVE.now(); }
    else if (FXT.ctrl(e, k) || FR.ctrl(e, k)) e.preventDefault();   // an effect, else frames: copy, paste, once more
    return;
  }
  if (S.mode === "slice" && e.key === "Alt") { e.preventDefault(); return; }   // Alt + click picks a part; alone it would open the browser's menu
  if (e.altKey) return;
  if (e.code === "Space") {
    if (e.target.closest?.("button, input, a, summary")) return;   // the key presses that button
    e.preventDefault();
    if (!e.repeat) togglePlay();
    return;
  }
  const mv = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (S.mode === "slice" && sliceKeyDown(e, k, mv)) return;
  if (FXT.key(e, k, mv) || WPN.key(e, k, mv) || FR.key(e, k)) return;
  if (mv && e.target.type !== "range") {
    if (S.mode === "joints") { e.preventDefault(); edit(() => setPoint(S.sel, mirrored() ? -mv[0] : mv[0], mv[1])); }
    else if (mv[0]) { e.preventDefault(); selectFrame((S.frame + mv[0] + frameCount()) % frameCount()); }
  } else if (k === "f") { S.view.auto = true; fitIfAuto(); requestDraw(); }
  else if (k === "g" && S.mode === "pose") groundFrame();
}

// ─── effects on frames ─────────────────────────────────────────────────────────

/** what rig-fx.js needs of the editor */
const FXT = createFx({
  K, partList: () => (S.doc.slice ? rigOut().parts : S.doc.parts), partName, gripNow, rigNow: rigOut, restNow, framesOf, frameCount, ownFrames, snapOpts,
  edit, liveEdit, endLive, cancelLive, changed, syncPanel, requestDraw, fitIfAuto, dirty, save: () => SAVE.flush(), saveOpts,
  setMode, setPlaying, selectFrame, markFrame, copied: w => { newest = w; }, copiedLast: () => newest,
  dpr, toScreen, toWorld, mirrored, tag, numberRow, segmented, group, fold
});

/** the weapon's frame on the canvas (rig-weapon.js) */
const WPN = createWeapon({
  state: () => S, wrap, showWeapon, poseNow, ownPose, ownFrames, frameCount, picked: () => FR.pickedList(), weaponNow, handFor: R.handFor, rigOut, snapOpts, handAt, restNow, toScreen, toWorld, dpr, mirrored,
  canvas: () => U.canvas, edit, liveEdit, requestDraw, tag, color: COLORS.sel, actBtn, numberRow, syncs: () => U.syncs
});

/** the window 换一个动作… and the scripts behind it (rig-motions.js) */
const MOT = createMotions({ K, partList, rigNow: rigOut, weaponNow, weaponHidden, setPlaying, ask, use: useMotion });

/** the kind of motion an action is, for the feet: one of the program's own, or the kind of a script */
const kindOfAct = act => { const t = S.doc.anims[act]?.template; return t && !isScript(t) ? t : MOT.groupOf(act); };
const FT = createFeet({ rigNow: () => rigNow(), poseNow: () => poseNow(), framesOf: act => framesOf(act), ownFrames: () => ownFrames(), edit, group, segmented, actBtn, busy, syncs: () => U.syncs, kindOfAct, seen: () => seenList(), setSeen: k => setSeen(k) });

/** the list of actions (rig-acts.js), frames as things (rig-frames.js) */
const ACT = createActs({ setAction, setPlaying, dirty, save: () => SAVE.flush(), post, docKey, where, undo: () => undo(), changed: () => changed(), syncTop, syncNews, loadAnim, endLive: () => { if (S.live) endLive(); } });
let newest = null;   // what was copied last: "fx" or "frames"
const FR = createFrames({ K, framesOf, frameCount, ownFrames, edit, setPlaying, setMode, selectFrame, moveFrame, markFrame, fxFrames: (c, n) => FXT.framesChanged(S.act, c, n), copied: w => { newest = w; }, unselectFx: () => { FXT.unselect(); } });

/** it saves by itself (rig-save.js) */
const SAVE = createSave({ dirty, docKey, save, draftPics, endLive: () => { if (S.live) endLive(); }, clash: () => FOL.asking(), say: (k, text) => S?.bar?.state(k, text) });
/** 存成我的动作 (rig-own.js) */
const OWN = createOwn({ K, rigNow: rigOut, weaponNow, framesOf, actionInfo, kindOfAct, ask, state: () => S, saved: key => MOT.added(key) });

/** 清除骨骼 (rig-clear.js) */
const CLR = createClear({ reopen });
/** everything from the server again, whatever is open here of that character → was it */
function reopen(id) {
  if (S?.id !== id) return false;
  const { el } = S;
  leave();
  el.replaceChildren();
  renderRig(el, id, {});
  return true;
}
async function clearClick() {
  const s = S;
  if (s.busy) return;
  setPlaying(false);
  const kept = await SAVE.flush();
  if (S !== s) return;
  if ((await CLR.clear([{ id: s.id, name: s.asset.name }], { dirty: !kept, save: () => SAVE.flush(), base: () => s.rev }))?.length) { s.saved = docKey(); SAVE.drop(s.id); reopen(s.id); }
}

/** what others change while it is open here (rig-follow.js) */
const FOL = createFollow({ reopen, dirty, save, ask, decided: () => SAVE.touch(), redraw: () => changed(), take: takeDisk, animsOf, actionName: k => S.data.actions.find(a => a.id === k)?.name || k, motionsChanged: () => MOT.reread(), acts: c => ACT.follow(c) });
