/**
 * PixelPipeline: the character of the skeleton editor (pixel workbench, 骨骼与特效) on the stage.
 * It opens an effect here with ?pp-key=…&pp-id=…&pp-act=…&pp-fx=…&pp-px=…, or sends the same by message when this page is already open. Then the stage shows that character
 * playing that action, and the effect is where, as big, turned, mirrored, fast and long, and starts when the keyframe says (docs/动画特效-接口约定.md). One click changes back to
 * the plain figure. Only the preview: exports never use it.
 * The other way: what is saved, renamed or moved here is told to the skeleton editor, so it shows the change at once.
 *   openAsked(ask)     the request → could the file be opened
 *   step(), rewind(), sound()    the next frame while playing, 播放 pressed, the sound that begins with this step
 *   rigNow(file, render)         what is on the stage at this moment, null = not him
 *   paintRig(ctx, now, …)        draws it
 */
import { compileVfxFile } from "@sdk/core/vfx-file.js";
import { effectMarks } from "@sdk/export/pp-clip.js";
import { findHitFrames } from "@sdk/export/engine-export.js";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import type { VfxFile } from "@ui/types/studio";
import { drawLayer, drawScene, STAGE, zoomOf, type StageTurn } from "./stage-draw";
import { saveAll, saveUnder } from "./stage-save";
import { useStage } from "./stage-state";
import { tr } from "./texts-stage";

export const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

export interface Ask { key: string; id: string; act: string; fx: string; px: string }
interface Figure { name: string; actionName: string; fps: number; loop: boolean; count: number; w: number; h: number; cx: number; base: number; height?: number; strip: HTMLImageElement; entry: any }

let A: Ask | null = null;          // the request
let D: Figure | null = null;       // the character
let failed = false;                // it couldn't be got
let on = true;                     // false = he wants the plain figure
let editor: Window | null = null;  // the skeleton editor's window
let tick: number | null = null;    // effect frames since the action began (null = not decided yet)
let given = -1;                    // the frame given to the stage last; another one now = somebody moved it by hand
let P: any = null;                 // /pp-shared/fx-play.js: how an effect is played on a keyframe (not there: as made)
let known: any = null;             // things of the effect that cost time, until it changes

const store = () => useStudioStore.getState();
const pathOf = (key?: string) => (key?.startsWith("file:") ? key.slice(5) : null);
const here = () => Boolean(A && store().activePath === pathOf(A.key));
const active = () => Boolean(on && D && here());
const changed = () => useStage.getState().bump();

/** for the bar under the stage */
export const rigState = () => (A?.id ? { ready: Boolean(D), failed, on, here: here(), name: D?.name || "", action: D?.actionName || "", frame: D?.entry ? D.entry.frame + 1 : null } : null);
export function setRig(v: boolean) { on = v; tick = null; if (v && failed) void loadFigure(); changed(); }

// ─── opened from there ─────────────────────────────────────────────────────────

export async function openAsked(ask: Ask): Promise<boolean> {
  A = ask; D = null; tick = null; on = true; failed = false; known = null;
  changed();
  const path = pathOf(ask.key);
  if (!path) return false;
  const s = store();
  try { await s.refreshTree(); await s.openFile(path); } catch (err: any) { s.showToast(tr("openFailed", { error: err.message })); return false; }
  if (ask.id && ask.act) loadFigure().then(() => { if (active()) { store().setPlaying(true); rewind(); } });
  return store().activePath === path;
}

async function loadFigure() {
  const mine = A!;
  failed = false;
  try {
    const r = await fetch(`${mine.px}/api/fx/stage?id=${encodeURIComponent(mine.id)}&act=${encodeURIComponent(mine.act)}`), d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
    const strip = new Image();
    strip.src = d.strip;
    await strip.decode();
    if (A !== mine) return;
    D = { ...d, strip, entry: d.fx.find((e: any) => e.id === mine.fx) || d.fx.find((e: any) => e.effect === mine.key) || null };
  } catch (err: any) {
    if (A === mine) { D = null; on = false; failed = true; store().showToast(tr("rigFailed", { error: err.message })); }
  }
  tick = null;
  changed();
}

// ─── the two pages talk ────────────────────────────────────────────────────────

const tell = (msg: unknown) => { try { if (A && editor && !editor.closed) editor.postMessage(msg, A.px); } catch { /* it was closed */ } };

export function listenToEditor() {
  editor = window.opener;
  const fxPlay = "/pp-shared/fx-play.js";   // (the pixel workbench's file, handed out by the server: not part of this page's build)
  import(/* @vite-ignore */ fxPlay).then(m => { P = m; known = null; changed(); }, () => null);
  window.addEventListener("message", async e => {
    const m = e.data;
    if (m?.pp !== "open" || !LOCAL.test(e.origin) || m.px !== e.origin || typeof m.key !== "string") return;
    editor = e.source as Window;
    editor.postMessage({ pp: "opened" }, e.origin);
    await saveAll();
    const text = (v: unknown) => String(v || ""), ask: Ask = { key: m.key, id: text(m.id), act: text(m.act), fx: text(m.fx), px: m.px };
    // (the address too: loading the page again shows the same)
    history.replaceState(null, "", `${location.pathname}?${new URLSearchParams(Object.entries(ask).map(([k, v]) => [`pp-${k}`, v]))}`);
    await openAsked(ask);
  });
  const bridge = getHostBridge(), write = bridge.writeFile.bind(bridge), move = bridge.moveEntry.bind(bridge);
  // (whoever saves: one after the other for each file, so that an older version never arrives last)
  const last = new Map<string, Promise<unknown>>();
  bridge.writeFile = (path, data) => {
    const run = (last.get(path) || Promise.resolve()).catch(() => null).then(() => write(path, data));
    last.set(path, run);
    return run.then(r => { tell({ pp: "saved", key: `file:${path}` }); return r; }).finally(() => { if (last.get(path) === run) last.delete(path); });
  };
  bridge.moveEntry = async (from, to) => {
    await saveUnder(from);
    const r = await move(from, to);
    moved(from, to);
    tell({ pp: "moved", from: `file:${from}`, to: `file:${to}` });
    return r;
  };
  // going back to the skeleton editor: what isn't written yet is written now, not in half a second
  window.addEventListener("blur", () => void saveAll());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void saveAll(); });
}
/** the effect he came for has another name or place */
export function moved(from: string, to: string) {
  const p = pathOf(A?.key);
  if (A && p && (p === from || p.startsWith(`${from}/`))) { A = { ...A, key: `file:${to}${p.slice(from.length)}` }; changed(); }
}

// ─── the action and the effect go by the same time: one frame of the effect is one step ────

/** everything in frames of the effect: where it starts, how long one round is (made again when the effect or its file changed) */
function timing(file: VfxFile, R: any) {
  const mode = file.playback?.mode || "oneshot", kind = `${mode}|${file.anchor?.type || ""}`;
  if (known?.render === R && known.entry === D!.entry && known.kind === kind) return known;
  const N = R.frameCount, loops = mode === "loop", per = R.fps / D!.fps;   // effect frames for one frame of the action
  const some = (f: any) => { for (const b of [f.front, f.back]) if (b) for (let i = 3; i < b.length; i += 4) if (b[i]) return true; return false; };
  // (like the cut strip the skeleton editor has: empty frames at the start don't count)
  let first = loops ? 0 : R.frames.findIndex(some);
  if (first < 0) first = 0;
  const hit = findHitFrames(R, file, N, mode).frame, e = D!.entry, key = (e?.frame || 0) * per;
  const begin = Math.max(0, key - (e?.align === "hit" && hit >= 0 ? hit - first : 0)), from = Math.round(begin - first), action = Math.round(D!.count * per);
  let round = loops ? action : Math.max(action, from + N);
  // a looping action is always seen whole; one that plays once stands a moment at the end
  round = D!.loop ? Math.max(1, Math.ceil(round / action - 0.02)) * action : round + (loops ? Math.round(R.fps * 0.5) : Math.max(0, Math.round(action + R.fps * 0.5) - round));
  let marks: any = null;
  try { marks = effectMarks(file, R, compileVfxFile(file, store().registry)); } catch (err) { console.warn("[stage]", err); }
  const base = { render: R, entry: D!.entry, kind, N, loops, per, action, marks };
  // faster or slower, only some pictures, several times: counted in pictures of what is played. A step is still 1 / fps of the effect as made
  if (e && P && Object.keys(P.cleanPlay(e)).length) {
    let last = N - 1;
    if (!loops) while (last > first && !some(R.frames[last])) last--;
    const clip = { fps: R.fps, count: last - first + 1, loop: loops, hitFrame: hit >= 0 ? hit - first : -1, travel: null }, p = P.fxPlay(clip, e, { fps: D!.fps });
    if (p !== clip) {
      const at = Math.max(0, key - (e.align === "hit" && p.hitFrame >= 0 ? p.hitFrame / p.pace : 0)), long = p.loop ? Math.max(0, action - at) : p.count / p.pace;
      round = D!.loop ? Math.max(1, Math.ceil((p.loop ? action : at + long) / action - 0.02)) * action : Math.round(Math.max(action, at + long) + R.fps * 0.5);
      return (known = { ...base, from: Math.round(at), round, hit: Math.max(0, p.hitFrame) / p.pace, own: { p, clip, first, at } });
    }
  }
  return (known = { ...base, from, round, hit: hit < 0 ? first : hit, own: null });
}
/** own: which picture of what is played, null = it isn't there */
const ownAt = (T: any, t: number): number | null => { const { p, at } = T.own, k = Math.floor((t - at) * p.pace + 1e-3); return t < 0 || k < 0 || (p.loop ? !D!.loop && t >= T.action : k >= p.count) ? null : k; };
/** the effect's frame at this moment, null = it isn't there */
function frameAt(T: any, t: number): number | null {
  if (T.own) { const k = ownAt(T, t); return k === null ? null : T.own.first + T.own.p.order[k % T.own.p.count]; }
  const i = t - T.from;
  return i < 0 ? null : T.loops ? (D!.loop || t < T.action ? i % T.N : null) : i < T.N ? i : null;
}
const give = (T: any, t: number) => (given = frameAt(T, t) ?? T.N - 1);   // not there: the last frame is held, so that frame 0 (its sound) comes when it starts

/** somebody else set the frame (the timeline, the curve editor), or nothing was shown yet: then the moment it hits. → the frame the stage should have */
function follow(T: any, frame: number): number {
  if (tick === null || tick >= T.round) { tick = Math.min(T.round - 1, Math.max(0, Math.ceil(T.from + T.hit))); return give(T, tick); }
  if (frame !== given) { tick = Math.max(0, Math.min(T.round - 1, T.own ? Math.ceil(T.own.at + Math.max(0, T.own.p.order.indexOf(frame - T.own.first)) / T.own.p.pace) : T.from + frame)); given = frame; }
  return frame;
}

const open = () => { const s = store(), tab = s.tabs.find(t => t.path === s.activePath), R = s.clipRuntime.render; return tab && R && active() ? { s, T: timing(tab.file, R), R } : null; };

/** the next frame while playing, null = as usual */
export function step(): number | null {
  const o = open();
  if (!o) return null;
  follow(o.T, o.s.currentFrame);
  tick = (tick! + 1) % o.T.round;
  changed();
  return give(o.T, tick);
}
/** 播放 was pressed: from the beginning of the action → true = the effect (and its sound) comes later */
export function rewind(): boolean {
  const o = open();
  if (!o) return false;
  tick = o.T.own ? -1 : 0;   // (own: the first step is the beginning, with its sound)
  const f = give(o.T, 0);
  o.s.setCurrentFrame(f);
  changed();
  return Boolean(o.T.own) || frameAt(o.T, 0) !== 0;
}
/** after a step: the sound that begins now [left, right], [] = none now, null = as usual */
export function sound(): Float32Array[] | null {
  const o = open(), baked = o?.s.clipRuntime.baked as any;
  if (!o || !baked || !o.T.own) return null;
  const T = o.T, { p, clip, first } = T.own, k = ownAt(T, tick!), was = tick ? ownAt(T, tick - 1) : null;
  if (k === null || (was !== null && Math.floor(k / p.count) === Math.floor(was / p.count))) return [];
  if (T.heardOf !== baked) {
    const n = baked.sampleRate || 44100, from = Math.round(first / clip.fps * n);
    T.heard = P.fxSound([baked.wetL, baked.wetR].map((c: Float32Array) => c.subarray(from)), n, clip, D!.entry, { fps: D!.fps });
    T.heardOf = baked;
  }
  return T.heard;
}

// ─── on the stage ──────────────────────────────────────────────────────────────

export interface RigNow { frame: number; i: number | null; pose: number; u: number; ox: number; oy: number; rect: { x: number; y: number; w: number; h: number }; turn: StageTurn; side: string | undefined; tick: number; round: number }

/** frame: what the stage has now. The result says which one it should have */
export function rigNow(file: VfxFile, R: any, frame: number): RigNow | null {
  if (!active() || !R) return null;
  const T = timing(file, R), f = follow(T, frame), t = Math.max(0, tick!), i = frameAt(T, t), k = Math.floor(t / T.per + 1e-6), d = D!, pose = d.loop ? k % d.count : Math.min(d.count - 1, k);
  const zoom = zoomOf(file, R.width, R.height), e = d.entry, s = e?.scale || 1, u = zoom / s;   // u = one pixel of the character
  const mark = T.marks?.[e?.mark || "body"] || { x: R.width * 0.42, y: R.height * 0.6 };
  const points = e?.points?.length ? e.points : [{ dx: 0, dy: -Math.round((d.height || 54) / 2) - 0.5, angle: 0 }], at = points.length > 1 ? points[pose] : points[0], home = points.length > 1 ? points[e.frame] : points[0];
  // the effect's canvas lies in the middle, as always; the character stands where the keyframe needs him
  const mid = (v: number) => (Number.isInteger(s) ? v * s + (s >> 1) : (v + 0.5) * s - 0.5), mx = mid(mark.x), my = mid(mark.y), vx = (STAGE - R.width * zoom) / 2, vy = (STAGE - R.height * zoom) / 2;
  const ox = Math.round(vx + (mx - d.cx - home.dx) * u), oy = Math.round(vy + (my - d.base - home.dy - 0.5) * u), x = ox + (d.cx + at.dx + 0.5) * u, y = oy + (d.base + at.dy + 1) * u;
  return { frame: f, i, pose, u, ox, oy, rect: { x: x - (mx + 0.5) * u, y: y - (my + 0.5) * u, w: R.width * zoom, h: R.height * zoom }, turn: { x, y, angle: at.angle || 0, flip: Boolean(at.flip) }, side: e?.layer, tick: t, round: T.round };
}

/** behind him, himself, in front of him. shown: the picture of the effect (while something is dragged not the one of the clip) */
export function paintRig(ctx: CanvasRenderingContext2D, n: RigNow, file: VfxFile, R: any, shown: { front: Uint8ClampedArray; back: Uint8ClampedArray } | null, sec: number) {
  const d = D!;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawScene(ctx, file, sec);
  const F = n.i === null ? null : shown || R.frames[n.i], layer = (px?: Uint8ClampedArray) => { if (F) drawLayer(ctx, px, R.width, R.height, n.rect, n.turn); };
  // (the keyframe may say: all of it in front of him, or behind him)
  if (n.side !== "front") layer(F?.back);
  if (n.side === "back") layer(F?.front);
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  const foot = Math.round(n.oy + (d.base + 1) * n.u), half = (d.height || 54) * 0.2 * n.u;
  ctx.fillRect(Math.round(n.ox + (d.cx + 0.5) * n.u - half), foot - Math.round(n.u), Math.round(half * 2), Math.max(1, Math.round(n.u * 2)));
  ctx.drawImage(d.strip, n.pose * d.w, 0, d.w, d.h, n.ox, n.oy, d.w * n.u, d.h * n.u);
  if (n.side === "front") layer(F?.back);
  if (n.side !== "back") layer(F?.front);
  ctx.restore();
  ctx.canvas.dataset.ppRig = JSON.stringify({ pose: n.pose, frame: n.i, tick: n.tick, of: n.round });
}
