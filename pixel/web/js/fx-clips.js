/**
 * The effects of the VFX workbench on this side: the list, the pictures of each one, the sounds, and the way over there.
 * Used by the skeleton editor (rig-fx.js) and the character page. What an effect shows when and where is always worked out by
 * shared/fx.js, the same code the server bakes and exports with; this file only fetches and draws.
 *
 * An effect is known by its key ("tpl:…" = built in, "file:…" = his). Its state:
 *   "loading"   on its way
 *   "ok"        clip and pictures are here
 *   "gone"      the VFX workbench doesn't have it (deleted, renamed, moved)
 *   "off"       the VFX workbench isn't running
 *   "bad"       it is there but can't be drawn
 * "gone" and "off" can have pictures too: the copy the server keeps with a character when it is baked (setAsset() says which one).
 */
import { h, api } from "./util.js";
import { loadRgba, rgbaToCanvas } from "./imageio.js";
import * as FX from "/shared/fx.js";

const NAMES_LS = "pp.fx.names";

const clips = new Map();       // key → { state, clip, back, front (rgba of the strips), error }
const sounds = new Map();      // key|v → Promise<AudioBuffer | null>
const watchers = new Set();
let asset = "";                // the character on the page: its copies
let effects = null;            // the last list that came: [item]
let off = null;                // why there is no list (text), null = fine
let answers = true;           // false = the workbench didn't answer at all (not just wrongly)
let listing = null;            // the request that is running

const tell = () => { for (const f of watchers) f(); };
/** f is called whenever something arrived or changed → call the result to stop */
export function watch(f) { watchers.add(f); return () => watchers.delete(f); }

/** another character: what came from the copies of the last one is asked for again */
export function setAsset(id) {
  if (id === asset) return;
  asset = id;
  for (const [k, c] of clips) if (c.state !== "ok" && c.state !== "loading") clips.delete(k);
}

// ─── names ─────────────────────────────────────────────────────────────────────

/** names seen before: a deleted effect, or one while the workbench is off, still has its name */
let names = null;
const nameBook = () => (names ??= (() => { try { return JSON.parse(localStorage.getItem(NAMES_LS)) || {}; } catch { return {}; } })());
const fileName = key => key.replace(/^(tpl|file):/, "").split("/").pop().replace(/\.vfx\.json$/, "");
export const effectName = (key, saved = "") => itemOf(key)?.name || clips.get(key)?.clip?.name || nameBook()[key] || saved || fileName(key);

// ─── the list ──────────────────────────────────────────────────────────────────

/** GET that keeps the body of a failed answer: { ok: false, off?, gone?, error } */
async function ask(path) {
  let r;
  try { r = await fetch(path); } catch { return { ok: false, error: "像素工作台的服务没有回应，看看启动窗口是不是关了" }; }
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  return r.ok && data.ok !== false ? data : { ...data, ok: false, error: data.error || `HTTP ${r.status}` };
}

export const itemOf = key => effects?.find(e => e.key === key) || null;
export const effectList = () => effects;
/** null = the list is here; a text = why not */
export const listError = () => off;
/** there is no list because the workbench isn't running; false = it runs, but can't do this (an old one) */
export const listOff = () => off !== null && !answers;

/** the list, fetched again → the items or null (listError() says why) */
export function loadList() {
  return (listing ??= (async () => {
    const r = await ask("/api/fx/effects");
    if (r.ok) {
      effects = r.items || [];
      off = null;
      const book = nameBook();
      for (const e of effects) book[e.key] = e.name;
      try { localStorage.setItem(NAMES_LS, JSON.stringify(book)); } catch { /* full: only the names are lost */ }
    } else { off = r.error; answers = !r.off; }
    listing = null;
    return r.ok ? effects : null;
  })());
}

/**
 * He may have been in the VFX workbench: what changed there shows at once → names of the effects in use that look different now.
 * keys: the ones that matter on this page.
 */
export async function refresh(keys) {
  // a character without effects: nothing to ask for
  if (!keys.length && !clips.size) return [];
  const was = off, list = await loadList();
  if (!list) { if (was !== off) tell(); return []; }
  const jobs = [], changed = [];
  for (const key of new Set([...keys, ...clips.keys()])) {
    const have = clips.get(key), item = itemOf(key);
    if (have?.state === "loading") continue;
    if (!item && have?.state === "gone") continue;
    if (have?.state === "ok" && have.clip.v === item?.v) continue;
    const had = item && have?.state === "ok";
    // (only what can be seen: another sound, or a slider that does nothing in this effect, is no news)
    jobs.push(fetchClip(key).then(now => { if (had && keys.includes(key) && now.look !== have.look) changed.push(effectName(key)); }));
  }
  await Promise.all(jobs);
  if (jobs.length || was) tell();
  return changed;
}

// ─── pictures ──────────────────────────────────────────────────────────────────

let running = 0;
const queue = [];
/** at most 3 at a time: the VFX workbench draws every effect when it is asked for the first time */
async function turn(job) {
  if (running >= 3) await new Promise(r => queue.push(r));
  running++;
  try { return await job(); } finally { running--; queue.shift()?.(); }
}

async function fetchClip(key) {
  const v = itemOf(key)?.v, r = await turn(() => ask(`/api/fx/clip?key=${encodeURIComponent(key)}${v ? `&v=${encodeURIComponent(v)}` : ""}${asset ? `&id=${encodeURIComponent(asset)}` : ""}`));
  let out;
  if (!r.ok) out = { state: r.gone ? "gone" : r.off ? "off" : "bad", clip: null, error: r.error };
  else {
    try {
      const [back, front] = await Promise.all([r.back, r.front].map(url => (url ? loadRgba(url) : null)));
      const { back: _, front: __, ...clip } = r;
      out = { state: r.gone ? "gone" : r.off ? "off" : "ok", clip, back, front, look: `${r.fps}|${r.count}|${r.loop}|${r.hitFrame}|${r.front}|${r.back}` };
    } catch { out = { state: "bad", clip: null, error: "特效的图打不开" }; }
  }
  clips.set(key, out);
  return out;
}

/** { state, clip, … } of an effect; asked for when it isn't here yet (watch() tells when it came) */
export function clipOf(key) {
  const have = clips.get(key);
  if (have) return have;
  const wait = { state: "loading", clip: null };
  clips.set(key, wait);
  fetchClip(key).then(tell);
  return wait;
}
/** for shared/fx.js: key → clip or null */
export const clipMap = keys => new Map([...new Set(keys)].map(k => [k, clipOf(k).clip]));

const canvases = new WeakMap();   // sprite → canvas

/** one cell as shared/fx.js draws it, (x, y) = its corner counted from the anchor pixel (anchor column, feet row); null = nothing on that layer */
function spriteOf(key, layer, cell) {
  const c = clips.get(key), rgba = c && FX.layerStrips(c.back?.rgba || null, c.front?.rgba || null, cell.layer)[layer];
  if (!rgba) return null;
  const p = FX.fxSprite(rgba, c.clip, cell);
  return { p, x: cell.dx - p.ax, y: cell.dy + 0.5 - p.ay };
}

/** layer: "back" | "front"; (ax, by) = the anchor pixel in the art pixels g is set to */
export function drawCell(g, key, layer, cell, ax, by) {
  const s = spriteOf(key, layer, cell);
  if (!s) return;
  if (!canvases.has(s.p)) canvases.set(s.p, rgbaToCanvas(s.p.rgba, s.p.w, s.p.h));
  g.drawImage(canvases.get(s.p), ax + s.x, by + s.y);
}

/** is there a pixel of this cell at (x, y), counted from the anchor pixel? */
export function cellHit(key, cell, x, y) {
  return ["front", "back"].some(layer => {
    const s = spriteOf(key, layer, cell), u = s && x - s.x, v = s && y - s.y;
    return s && u >= 0 && v >= 0 && u < s.p.w && v < s.p.h && s.p.rgba[(v * s.p.w + u) * 4 + 3] >= 128;
  });
}

// ─── little moving pictures (the chooser, the settings) ────────────────────────

const cards = new Set();
let cardRaf = 0;

/** A canvas that plays an effect as long as it is on the page. size in CSS pixels. */
export function movingPicture(key, size) {
  const k = window.devicePixelRatio || 1, canvas = h("canvas", { class: "fx-moving px", width: Math.round(size * k), height: Math.round(size * k), "data-effect": key, style: { width: `${size}px`, height: `${size}px` } });
  cards.add({ canvas, key, shown: "", seen: false });
  cardRaf ||= requestAnimationFrame(cardTick);
  return canvas;
}

function cardTick(now) {
  for (const c of cards) {
    if (!c.canvas.isConnected) { if (c.seen) cards.delete(c); continue; }
    c.seen = true;
    const b = c.canvas.getBoundingClientRect();
    if (b.bottom < 0 || b.top > innerHeight) continue;
    const box = c.canvas.closest(".fx-list")?.getBoundingClientRect();
    if (box && (b.bottom < box.top || b.top > box.bottom)) continue;   // scrolled away: not even asked for
    const s = clipOf(c.key), clip = s.clip;
    // a short break between two rounds, so it is seen where one begins; meanwhile a shadow of it, so no card is ever empty
    const n = clip ? Math.floor(now / 1000 * clip.fps) % (clip.loop ? clip.count : clip.count + Math.round(clip.fps * 0.35)) : -1, rest = clip && n >= clip.count, i = rest ? Math.max(0, clip.hitFrame) : n;
    const shown = `${s.state}|${clip?.v}|${n < clip?.count ? i : "-"}`;
    if (shown === c.shown) continue;
    c.shown = shown;
    c.canvas.dataset.state = s.state;
    const g = c.canvas.getContext("2d"), { width: W, height: H } = c.canvas;
    g.clearRect(0, 0, W, H);
    if (!clip) continue;
    g.globalAlpha = rest ? 0.25 : 1;
    const fit = Math.min(W / clip.w, H / clip.h), z = fit >= 1 ? Math.floor(fit) : fit;
    g.imageSmoothingEnabled = z < 1;
    for (const layer of ["back", "front"]) {
      const p = s[layer];
      if (p) { p.canvas ||= rgbaToCanvas(p.rgba, p.w, p.h); g.drawImage(p.canvas, i * clip.w, 0, clip.w, clip.h, Math.round((W - clip.w * z) / 2), Math.round((H - clip.h * z) / 2), clip.w * z, clip.h * z); }
    }
  }
  cardRaf = cards.size ? requestAnimationFrame(cardTick) : 0;
}

// ─── sound ─────────────────────────────────────────────────────────────────────

let audio = null;
const playing = new Set();

/** the sound of an effect, fetched once: Promise<AudioBuffer | null>. Ask early, so the first one isn't late */
export function loadSound(key) {
  const clip = clips.get(key)?.clip;
  if (!clip) return null;
  audio ||= new AudioContext();
  const id = `${key}|${clip.v}`;
  if (!sounds.has(id)) sounds.set(id, fetch(`/api/fx/sound?key=${encodeURIComponent(key)}&v=${encodeURIComponent(clip.v)}&id=${encodeURIComponent(asset)}`).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => (b ? audio.decodeAudioData(b) : null)).catch(() => null));
  return sounds.get(id);
}
const shaped = new Map();   // key|v|how it is played → AudioBuffer
/** plays the sound of an effect now (an effect without one: nothing). f: the entry that says how it is played, action { fps } */
export async function playSound(key, f = {}, action = { fps: 10 }) {
  try {
    let buffer = await loadSound(key);
    const clip = clips.get(key)?.clip;
    if (!buffer || !clip) return;
    if (FX.fxPlay(clip, f, action) !== clip) {
      const id = JSON.stringify([key, clip.v, FX.cleanPlay(f), f.lasts ? action.fps : 0]);
      if (!shaped.has(id)) {
        const ch = FX.fxSound(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate, clip, f, action), own = audio.createBuffer(ch.length, ch[0].length, buffer.sampleRate);
        ch.forEach((c, i) => own.copyToChannel(c, i));
        if (shaped.size > 30) shaped.delete(shaped.keys().next().value);
        shaped.set(id, own);
      }
      buffer = shaped.get(id);
    }
    if (audio.state === "suspended") await audio.resume();
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    src.onended = () => playing.delete(src);
    playing.add(src);
    src.start();
  } catch (err) { console.warn("sound", err); }
}
export function stopSounds() { for (const s of playing) { try { s.stop(); } catch { /* not started */ } } playing.clear(); }

// ─── over to the VFX workbench ─────────────────────────────────────────────────

/** a copy of an effect (from = its key) or a new one (from = null) as 「我的特效」 → its item */
export async function newEffect(from, name) {
  const { item } = await api("/api/fx/new", { method: "POST", body: { from, ...(name ? { name } : {}) } });
  effects = [...(effects || []).filter(e => e.key !== item.key), item];
  nameBook()[item.key] = item.name;
  return item;
}

let bench = null;   // the window opened last
let benchAt = "";   // its address (origin)

/** f(message) for what the workbench opened from here says: { pp: "saved", key } | { pp: "moved", from, to } → call the result to stop */
export function listenBench(f) {
  const on = e => { if (bench && e.source === bench && e.origin === benchAt && (e.data?.pp === "saved" || e.data?.pp === "moved")) f(e.data); };
  window.addEventListener("message", on);
  return () => window.removeEventListener("message", on);
}

/**
 * Open an effect in the VFX workbench; when its window is still open, that one is used. stage: { id, act, fx } = the character, the
 * action and the keyframe that are shown there. Call it right from the click (win = blankWindow()), else the browser blocks the window.
 */
export async function openBench(win, key, stage) {
  const { vfxUrl } = await api("/api/info"), url = new URL(vfxUrl);
  const ask = { key, ...stage, px: location.origin };
  url.search = new URLSearchParams(Object.entries(ask).map(([k, v]) => [`pp-${k}`, v])).toString();
  if (!win) return false;
  // a workbench that is already open there (also from before this page was loaded again) answers; then nothing has to be loaded
  // again and nothing he does there gets lost. An empty window is ours to read, the workbench (another address) isn't
  let empty = false;
  try { empty = win.location.href === "about:blank"; } catch { /* another address */ }
  const answered = !empty && await new Promise(done => {
    const timer = setTimeout(() => end(false), 700), end = v => { clearTimeout(timer); window.removeEventListener("message", on); done(v); };
    const on = e => { if (e.source === win && e.origin === url.origin && e.data?.pp === "opened") end(true); };
    window.addEventListener("message", on);
    win.postMessage({ pp: "open", ...ask }, url.origin);
  });
  if (!answered) win.location.href = url.href;
  bench = win;
  benchAt = url.origin;
  win.focus();
  return true;
}
/** the workbench's window: the one that is open, or an empty new one */
export const blankWindow = () => (bench && !bench.closed ? bench : window.open("", "pp-vfx", benchLook()));
/** in the app's own window (no address bar) the other workbench gets one like it, not a browser window with tabs */
export const benchLook = () => (matchMedia("(display-mode: standalone)").matches ? `popup,width=${Math.min(1500, screen.availWidth)},height=${Math.min(940, screen.availHeight)}` : "");
