/**
 * PixelPipeline: the character of the skeleton editor in the game preview (not part of upstream anormal-vfx-pix).
 * The skeleton editor (pixel workbench) opens an effect here with ?pp-key=…&pp-id=…&pp-act=…&pp-fx=…&pp-px=…, or sends the same by message when
 * this page is already open. Then the preview shows that character playing that action, and the effect starts when and where the keyframe says.
 * One click changes back to the plain figure. Preview only: exports never use this canvas.
 *
 * The other way: what is saved, renamed or moved here is told to the skeleton editor, so it shows the change at once.
 *
 * main.js calls start() / step() / rewind(), stage-panel.js calls drawRigStage(); everything else hangs on objects that are there anyway.
 */
import { compileFile } from "../graph-state.js";
import { drawStageBackdrop } from "../../sdk/stage/scenes.js";
import { effectMarks } from "../../sdk/export/pp-clip.js";
import { findHitFrames } from "../../sdk/export/engine-export.js";
import { watchLife, tabsBack } from "./restart.js";
import { followFiles } from "./follow.js";

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

let H = null;        // what main.js gave to start()
let A = null;        // the request: { key, id, act, fx, px }
let D = null;        // the character: { name, actionName, fps, loop, count, w, h, cx, base, strip (image), entry }
let on = true;       // false = he wants the plain figure
let editor = null;   // the skeleton editor's window
let bar = null;
let tick = null;     // effect frames since the action began (null = not decided yet)
let set = -1;        // the frame given to the preview last; another one now = somebody moved it by hand
let P = null;        // /pp-shared/fx-play.js: how an effect is played on a keyframe (not there: as made)
let known = null;    // things of the effect that cost time, until it changes

const pathOf = key => (key?.startsWith("file:") ? key.slice(5) : null);
const active = () => Boolean(on && D && A && H && H.tabs.activePath === pathOf(A.key));

// @section start | 打开页面时：有没有人叫我们打开哪个特效
export async function start(hooks) {
  H = hooks;
  import("/pp-shared/fx-play.js").then(m => { P = m; known = null; }, () => null);
  editor = window.opener;
  listen();
  // (?pp-ai=1: the skeleton editor sends him here to set up the AI, which both workbenches use)
  if (new URLSearchParams(location.search).has("pp-ai")) setTimeout(() => document.getElementById("btn-ai-config")?.click(), 300);
  const q = new URLSearchParams(location.search), ask = Object.fromEntries(["key", "id", "act", "fx", "px"].map(k => [k, q.get(`pp-${k}`) || ""]));
  watchLife(hooks);
  followFiles(hooks);
  const back = await tabsBack(hooks);   // (loaded again after a restart: the same tabs)
  return ask.key && LOCAL.test(ask.px) ? open(ask) : back;
}

/** → true when the file could be opened */
async function open(ask) {
  A = ask; D = null; tick = null; on = true; known = null;
  drawBar();
  const path = pathOf(ask.key);
  if (!path) return false;
  await H.refreshTree();
  await H.openFile(path);
  const ok = H.tabs.activePath === path;
  if (ask.id && ask.act) loadStage().then(() => { if (active()) H.play(); });
  return ok;
}

async function loadStage() {
  const mine = A;
  try {
    const r = await fetch(`${A.px}/api/fx/stage?id=${encodeURIComponent(A.id)}&act=${encodeURIComponent(A.act)}`), d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
    const strip = new Image();
    strip.src = d.strip;
    await strip.decode();
    if (A !== mine) return;
    const key = A.key, entry = d.fx.find(e => e.id === A.fx) || d.fx.find(e => e.effect === key) || null;
    D = { ...d, strip, entry };
  } catch (err) {
    if (A === mine) { D = null; H.toast(`人物没拿到，先用普通小人：${err.message}`); }
  }
  tick = null;
  drawBar();
}

// @section talk | 和骨骼编辑器互相说话：那边让打开，这边告诉那边存了、改名了
function listen() {
  window.addEventListener("message", async e => {
    const m = e.data;
    if (m?.pp !== "open" || !LOCAL.test(e.origin) || m.px !== e.origin || typeof m.key !== "string") return;
    editor = e.source;
    e.source.postMessage({ pp: "opened" }, e.origin);
    await flush();
    // (the address too: loading the page again shows the same)
    const q = new URLSearchParams(["key", "id", "act", "fx", "px"].map(k => [`pp-${k}`, String(m[k] || "")]));
    history.replaceState(null, "", `${location.pathname}?${q}`);
    await open({ key: m.key, id: String(m.id || ""), act: String(m.act || ""), fx: String(m.fx || ""), px: m.px });
  });
  const { fsClient } = H, saveNow = fsClient.saveNow.bind(fsClient), move = fsClient.move.bind(fsClient);
  fsClient.saveNow = async (path, ...rest) => { const ok = await saveNow(path, ...rest); if (ok) tell({ pp: "saved", key: `file:${path}` }); return ok; };
  fsClient.move = async (from, to) => {
    const r = await move(from, to);
    if (A && pathOf(A.key)) { const p = pathOf(A.key); if (p === from || p.startsWith(`${from}/`)) A.key = `file:${to}${p.slice(from.length)}`; }
    tell({ pp: "moved", from: `file:${from}`, to: `file:${to}` });
    return r;
  };
  // going back to the skeleton editor: what isn't written yet is written now, not in a second
  window.addEventListener("blur", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}
const tell = msg => { try { if (A && editor && !editor.closed) editor.postMessage(msg, A.px); } catch { /* it was closed */ } };
const flush = () => Promise.all(H.tabs.tabs.filter(t => t.dirty).map(t => H.fsClient.saveNow(t.path, t.store.file)));

// @section bar | 预览下面一条：现在是谁在放哪个动作，点一下换回普通小人
function drawBar() {
  if (!bar) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./rig-stage.css", import.meta.url).href;
    document.head.appendChild(link);
    bar = document.createElement("div");
    bar.className = "pp-rig-bar";
    document.querySelector(".sp-stage-box").after(bar);
  }
  bar.classList.toggle("hidden", !A?.id);
  // (how high the plain figure is doesn't matter while somebody else stands there)
  document.querySelector(".pp-ref-row")?.style.setProperty("display", active() ? "none" : "");
  if (!A?.id) return;
  const who = document.createElement("div");
  who.className = "pp-rig-who";
  const here = H.tabs.activePath === pathOf(A.key);
  who.textContent = !D ? "正在拿人物…" : !here ? `「${D.name}」在另一个特效的标签里` : `${D.name} · ${D.actionName}${D.entry ? ` · 第 ${D.entry.frame + 1} 帧` : ""}`;
  who.title = D && here ? `预览里是骨骼编辑器的「${D.name}」在放「${D.actionName}」，特效的位置和时间就是关键帧上的。改了会自动存，回到骨骼编辑器就能看到` : "";
  const seg = document.createElement("div");
  seg.className = "pp-rig-seg";
  for (const [v, text, title] of [[true, "这个人物", "骨骼编辑器里的人物和动作"], [false, "普通小人", "原来的参考小人"]]) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.title = title; b.dataset.ppRig = v ? "figure" : "plain"; b.className = on === v ? "on" : ""; b.disabled = !D && v;
    b.addEventListener("click", () => { on = v; tick = null; drawBar(); });
    seg.appendChild(b);
  }
  bar.replaceChildren(who, seg);
  bar.dataset.path = H.tabs.activePath || "";
}

// @section time | 动作和特效按同一个时间走：特效的一帧是一步
/** everything in frames of the effect: where it starts, how long one round is (made again when the effect or its file changed) */
function timing(rt, file) {
  const R = rt.render;
  if (known?.rt === rt && known.version === rt.version && known.render === R && known.entry === D.entry) return known;
  const N = R.frameCount, mode = file.playback?.mode || "oneshot", loops = mode === "loop", per = R.fps / D.fps;   // effect frames for one frame of the action
  const some = f => { for (const b of [f.front, f.back]) if (b) for (let i = 3; i < b.length; i += 4) if (b[i]) return true; return false; };
  // (like the cut strip the skeleton editor has: empty frames at the start don't count)
  let first = loops ? 0 : R.frames.findIndex(some);
  if (first < 0) first = 0;
  const hit = findHitFrames(R, file, N, mode).frame, e = D.entry, key = (e?.frame || 0) * per;
  const begin = Math.max(0, key - (e?.align === "hit" && hit >= 0 ? hit - first : 0)), from = Math.round(begin - first), action = Math.round(D.count * per);
  let round = loops ? action : Math.max(action, from + N);
  // a looping action is always seen whole; one that plays once stands a moment at the end
  round = D.loop ? Math.max(1, Math.ceil(round / action - 0.02)) * action : round + (loops ? Math.round(R.fps * 0.5) : Math.max(0, Math.round(action + R.fps * 0.5) - round));
  let marks = null, own = null;
  // faster or slower, only some pictures, several times: counted in pictures of what is played. A step is still 1 / fps of the effect as made
  if (e && P && Object.keys(P.cleanPlay(e)).length) {
    let last = N - 1;
    if (!loops) while (last > first && !some(R.frames[last])) last--;
    const clip = { fps: R.fps, count: last - first + 1, loop: loops, hitFrame: hit >= 0 ? hit - first : -1, travel: null }, p = P.fxPlay(clip, e, { fps: D.fps });
    if (p !== clip) {
      const at = Math.max(0, key - (e.align === "hit" && p.hitFrame >= 0 ? p.hitFrame / p.pace : 0)), long = p.loop ? Math.max(0, action - at) : p.count / p.pace;
      own = { p, clip, first, at };
      round = D.loop ? Math.max(1, Math.ceil((p.loop ? action : at + long) / action - 0.02)) * action : Math.round(Math.max(action, at + long) + R.fps * 0.5);
      try { marks = effectMarks(file, R, compileFile(file, window.__vfxStudio.registry)); } catch (err) { console.warn("[rig-stage]", err); }
      return (known = { rt, version: rt.version, render: R, entry: D.entry, N, loops, per, from: Math.round(at), round, action, hit: Math.max(0, p.hitFrame) / p.pace, marks, own });
    }
  }
  try { marks = effectMarks(file, R, compileFile(file, window.__vfxStudio.registry)); } catch (err) { console.warn("[rig-stage]", err); }
  return (known = { rt, version: rt.version, render: R, entry: D.entry, N, loops, per, from, round, action, hit: hit < 0 ? first : hit, marks });
}
/** own: which picture of what is played, null = it isn't there */
const ownAt = (T, t) => { const { p, at } = T.own, k = Math.floor((t - at) * p.pace + 1e-3); return t < 0 || k < 0 || (p.loop ? !D.loop && t >= T.action : k >= p.count) ? null : k; };
/** the effect's frame at this moment, null = it isn't there */
const frameAt = (T, t) => {
  if (T.own) { const k = ownAt(T, t); return k === null ? null : T.own.first + T.own.p.order[k % T.own.p.count]; } const i = t - T.from; return i < 0 ? null : T.loops ? (D.loop || t < T.action ? i % T.N : null) : i < T.N ? i : null; };
const give = (T, t) => { const i = frameAt(T, t); return (set = i ?? T.N - 1); };   // not there: the last frame is held, so that frame 0 (its sound) comes when it starts

/** main.js' loop: the next frame of the open file, null = as usual */
export function step(rt, key) {
  if (key !== "__file_stage__" || !active()) return null;
  const T = timing(rt, H.tabs.activeTab.store.file);
  follow(T, rt);
  tick = (tick + 1) % T.round;
  return give(T, tick);
}
/** 播放 was pressed: from the beginning of the action. true = the effect (and its sound) comes later */
export function rewind(rt) {
  if (!rt?.render || !active()) return false;
  const T = timing(rt, H.tabs.activeTab.store.file);
  if (T.own) { tick = -1; rt.frame = give(T, 0); return true; }   // (the first step is the beginning, with its sound)
  tick = 0;
  rt.frame = give(T, 0);
  return frameAt(T, 0) !== 0;
}
/** main.js' loop, after a step: the sound that begins now [left, right], [] = none now, null = as usual */
export function sound(rt, key) {
  if (key !== "__file_stage__" || !active() || !rt.baked) return null;
  const T = timing(rt, H.tabs.activeTab.store.file);
  if (!T.own) return null;
  const { p, clip, first } = T.own, k = ownAt(T, tick), was = tick ? ownAt(T, tick - 1) : null;
  if (k === null || (was !== null && Math.floor(k / p.count) === Math.floor(was / p.count))) return [];
  T.heard ??= (() => { const n = rt.baked.sampleRate || 44100, from = Math.round(first / clip.fps * n); return P.fxSound([rt.baked.wetL, rt.baked.wetR].map(c => c.subarray(from)), n, clip, D.entry, { fps: D.fps }); })();
  return T.heard;
}
/** somebody else set the frame (the curve editor), or nothing was shown yet: then the moment it hits */
function follow(T, rt) {
  if (tick === null || tick >= T.round) { tick = Math.min(T.round - 1, Math.max(0, Math.ceil(T.from + T.hit))); rt.frame = give(T, tick); }
  else if (rt.frame !== set) { tick = Math.max(0, Math.min(T.round - 1, T.own ? Math.ceil(T.own.at + Math.max(0, T.own.p.order.indexOf(rt.frame - T.own.first)) / T.own.p.pace) : T.from + rt.frame)); set = rt.frame; }
}

// @section draw | 画一帧：身后的特效、人物、身前的特效
const scratch = document.createElement("canvas");

/** stage-panel.js: draws the whole preview when the character is on it → false = the plain figure */
export function drawRigStage(ctx, cw, ch, { file, rt, nowSec }) {
  if (bar && A?.id && bar.dataset.path !== (H.tabs.activePath || "")) drawBar();
  if (!active()) return false;
  const T = timing(rt, file), R = rt.render;
  follow(T, rt);
  const at0 = Math.max(0, tick), i = frameAt(T, at0), k = Math.floor(at0 / T.per + 1e-6), pose = D.loop ? k % D.count : Math.min(D.count - 1, k);
  const zoom = Math.max(1, Math.min(3, file.stage?.zoom ?? 2)) * (cw / 320), e = D.entry, s = e?.scale || 1, u = zoom / s;   // u = one pixel of the character
  const mark = T.marks?.[e?.mark || "body"] || { x: R.width * 0.42, y: R.height * 0.6 };
  const points = e?.points?.length ? e.points : [{ dx: 0, dy: -Math.round((D.height || 54) / 2) - 0.5, angle: 0 }], at = points.length > 1 ? points[pose] : points[0], home = points.length > 1 ? points[e.frame] : points[0];
  // the effect's canvas lies in the middle, as always; the character stands where the keyframe needs him
  const mid = v => (Number.isInteger(s) ? v * s + (s >> 1) : (v + 0.5) * s - 0.5), mx = mid(mark.x), my = mid(mark.y), vx = (cw - R.width * zoom) / 2, vy = (ch - R.height * zoom) / 2;
  const ox = Math.round(vx + (mx - D.cx - home.dx) * u), oy = Math.round(vy + (my - D.base - home.dy - 0.5) * u);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.scale(cw / 160, ch / 160);
  drawStageBackdrop(ctx, 160, 160, file.stage?.scene || "cathedral", nowSec);
  ctx.restore();
  const layer = px => {
    if (i === null || !px) return;
    if (scratch.width !== R.width || scratch.height !== R.height) { scratch.width = R.width; scratch.height = R.height; }
    scratch.getContext("2d").putImageData(new ImageData(px, R.width, R.height), 0, 0);
    ctx.save();
    ctx.translate(ox + (D.cx + at.dx + 0.5) * u, oy + (D.base + at.dy + 1) * u);
    ctx.rotate((at.angle || 0) * Math.PI / 180);
    if (at.flip) ctx.scale(-1, 1);
    ctx.drawImage(scratch, -(mx + 0.5) * u, -(my + 0.5) * u, R.width * zoom, R.height * zoom);
    ctx.restore();
  };
  // (the keyframe may say: all of it in front of him, or behind him)
  const F = R.frames[i ?? 0], side = e?.layer;
  if (side !== "front") layer(F.back);
  if (side === "back") layer(F.front);
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  const foot = Math.round(oy + (D.base + 1) * u), half = (D.height || 54) * 0.2 * u;
  ctx.fillRect(Math.round(ox + (D.cx + 0.5) * u - half), foot - Math.round(u), Math.round(half * 2), Math.max(1, Math.round(u * 2)));
  ctx.drawImage(D.strip, pose * D.w, 0, D.w, D.h, ox, oy, D.w * u, D.h * u);
  if (side === "front") layer(F.back);
  if (side !== "back") layer(F.front);
  ctx.restore();
  ctx.canvas.dataset.ppRig = JSON.stringify({ pose, frame: i, tick, of: T.round });
  return true;
}
