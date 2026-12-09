/**
 * Skeleton motions as scripts (/api/motions...): the built-in ones, his own, and new ones made by an AI. Contract: docs/动作库-接口约定.md, the script and
 * how it becomes frames: shared/motion.js.
 *   GET    /api/motions?body=human[&full=1]   { ok, items: [{ key, body, name, kind, about, needs, frames, fps, loop, hit, at? }] }   full: with `motion`
 *   GET    /api/motions/<key>[?body=]         { ok, key, motion }; gone → 404 { gone: true }
 *   POST   /api/motions        { motion }     → { ok, key, motion, problems }   saved as his own, never over another one
 *   PATCH  /api/motions/<key>  { name }       → { ok, before }    only his own; the key stays, so the actions that use it go on
 *   DELETE /api/motions/<key>                 → { ok, bin }       only his own, into the bin; actions that use it keep the frames they were saved with
 *   GET    /api/motions/ai[?rigId=]           { ok, ready, channel, model, label, why, configUrl, off?, busy? }
 *   POST   /api/motions/ai     { rigId, action, kind, text, from?, before? } → { ok, motion, problems, model, rounds, seconds }
 * key: "preset:<id>" = presets/motions/<body>/<id>.json (in the repository), "mine:<id>" = data/motions/<id>.json. In rig.json: anims.<action>.template.
 *
 * The AI is the VFX workbench's: its server asks it (pp-routes.mjs, ai/pp-motion.mjs), with the channel and the key set up there. This server sends what the
 * figure is like and gets JSON back. The answer is data: cleanMotion builds a script of known fields from it, checkMotion looks at the frames. What they
 * find goes back to the AI at most twice; then he gets the best one, and in plain words what is still wrong with it that he can do something about.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as M from "../shared/motion.js";
import * as R from "../shared/rig.js";
import { kindOf, isKind } from "../shared/bodies.js";
import { boxUp, patient } from "./boxes.mjs";
import { ask as worked, now as quick, calmly } from "./heavy.mjs";

const PRESETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "presets", "motions");
const KEY = /^(preset|mine):([a-z0-9_]{1,60})$/, KINDS = ["move", "attack", "idle", "death", "other"], ASSET_ID = /^[a-z0-9_-]{4,64}$/i;
/** the pages' actions → what they are */
const KIND_OF = { walk: "move", run: "move", attack: "attack", idle: "idle", death: "death" };
const MAX_TEXT = 500, MAX_SCRIPT = 200 * 1024, MAX_MINE = 500;
/** no new correction round after this; from when on the browser gets a sign of life (some give up after five minutes of silence) */
const ENOUGH_MS = 300000, QUIET_MS = 100000;
const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });

export const isMotionKey = key => KEY.test(typeof key === "string" ? key : "");

// ─── files ─────────────────────────────────────────────────────────────────────

const cache = new Map();   // file → { stamp, motion, order }
/** a script from disk, cleaned; null = not there or no use */
function load(file) {
  let stamp;
  try { const s = fs.statSync(file); if (!s.isFile() || s.size > MAX_SCRIPT) return null; stamp = `${s.mtimeMs}|${s.size}`; } catch { cache.delete(file); return null; }
  const had = cache.get(file);
  if (had?.stamp === stamp) return had.motion;
  let motion = null, order = 999;
  try {
    const src = JSON.parse(fs.readFileSync(file, "utf8"));
    if (isKind(src?.body)) motion = M.cleanMotion(src, kindOf(src)).motion;
    if (motion) motion = { ...motion, id: path.basename(file, ".json") };
    if (Number.isFinite(src?.order)) order = src.order;   // (only where it stands among the built-in ones)
  } catch (err) { console.error(`动作 ${file} 读不出来：${err.message}`); }
  cache.set(file, { stamp, motion, order });
  return motion;
}
const mineDir = dataDir => path.join(dataDir, "motions");
const jsonIn = dir => { try { return fs.readdirSync(dir).filter(f => /^[a-z0-9_]{1,60}\.json$/.test(f)).sort(); } catch { return []; } };

/** a script by its key; body: which kind of figure it is for (two kinds may have a "run"). null = not there (any more) */
export function readMotion(dataDir, key, body = null) {
  const m = KEY.exec(typeof key === "string" ? key : "");
  if (!m) return null;
  if (m[1] === "mine") { const s = load(path.join(mineDir(dataDir), `${m[2]}.json`)); return s && (!body || s.body === body) ? s : null; }
  for (const b of body ? [body] : ["human", ...jsonDirs().filter(d => d !== "human")]) if (isKind(b)) { const s = load(path.join(PRESETS, b, `${m[2]}.json`)); if (s?.body === b) return s; }
  return null;
}
const jsonDirs = () => { try { return fs.readdirSync(PRESETS).filter(isKind); } catch { return []; } };

export function listMotions(dataDir, body, full) {
  const item = (key, s, more = {}) => ({ key, body: s.body, name: s.name, kind: s.kind, about: s.about || "", needs: s.needs || null, frames: s.frames, fps: s.fps, loop: Boolean(s.loop), hit: s.hit || [], ...more, ...(full ? { motion: s } : {}) });
  const rank = i => KINDS.indexOf(i.kind), out = [];
  for (const b of body ? [body] : jsonDirs()) for (const f of jsonIn(path.join(PRESETS, b))) { const file = path.join(PRESETS, b, f), s = load(file); if (s?.body === b) out.push([cache.get(file).order, item(`preset:${s.id}`, s)]); }
  out.sort(([a, p], [b, q]) => rank(p) - rank(q) || a - b);
  const mine = [];
  for (const f of jsonIn(mineDir(dataDir))) { const full = path.join(mineDir(dataDir), f), s = load(full); if (s && (!body || s.body === body)) mine.push(item(`mine:${s.id}`, s, { at: fs.statSync(full).mtime.toISOString() })); }
  return [...out.map(([, i]) => i), ...mine.sort((a, b) => (a.at < b.at ? 1 : -1))];
}

/** his own: the same script again gives the same key, another one with the same name or id gets a new one */
export function saveMotion(dataDir, src) {
  if (!src || typeof src !== "object" || Array.isArray(src)) throw fail(400, "没有动作");
  if (!isKind(src.body)) throw fail(400, "不知道这个动作是给哪种体型的");
  const { motion, problems } = M.cleanMotion(src, kindOf(src));
  if (!motion) throw fail(422, `这个动作用不了：${problems[0] || "内容不对"}`, { problems });
  const dir = mineDir(dataDir), all = jsonIn(dir).map(f => load(path.join(dir, f))).filter(Boolean);
  const core = s => JSON.stringify({ ...s, id: 0, name: 0 }), plain = n => n.replace(/ \d+$/, ""), twin = all.find(s => core(s) === core(motion) && plain(s.name) === plain(motion.name));
  if (twin) return { key: `mine:${twin.id}`, motion: twin, problems };
  if (all.length >= MAX_MINE) throw fail(400, `你的动作已经有 ${MAX_MINE} 个了，先删掉几个`);
  const name = String(motion.name || "我的动作").slice(0, 40), names = new Set(all.map(s => s.name)), base = String(motion.id || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || `m_${createHash("sha1").update(name).digest("hex").slice(0, 8)}`;
  let title = name;
  for (let n = 2; names.has(title); n++) title = `${name} ${n}`;
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; n < 10000; n++) {
    const id = n === 1 ? base : `${base}_${n}`, out = { ...motion, id, name: title }, file = path.join(dir, `${id}.json`);
    try { fs.writeFileSync(file, JSON.stringify(out, null, 2), { encoding: "utf8", flag: "wx" }); } catch (err) { if (err.code === "EEXIST") continue; throw err; }
    return { key: `mine:${id}`, motion: load(file) || out, problems };
  }
  throw fail(409, "同名的动作太多了，换个名字");
}

/** out of the bin (things.mjs): under its old key, so that the actions that were made with it find it again */
export function restoreMotion(ctx, box) {
  const file = String(box.info.file || ""), to = path.join(mineDir(ctx.DATA_DIR), file);
  if (!/^[a-z0-9_]{1,60}\.json$/.test(file)) throw fail(422, "回收站里的这一条坏了");
  if (fs.existsSync(to)) { const r = saveMotion(ctx.DATA_DIR, JSON.parse(fs.readFileSync(path.join(box.dir, file), "utf8"))); return { type: "motion", id: null, name: r.motion.name, motion: r.key, text: `动作「${r.motion.name}」回来了` }; }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  patient(() => fs.copyFileSync(path.join(box.dir, file), to)); cache.delete(to);
  return { type: "motion", id: null, name: box.name, motion: `mine:${file.slice(0, -5)}`, text: `动作「${box.name}」回来了` };
}

// ─── what the AI is told about the figure ──────────────────────────────────────

const r2 = v => Math.round(v * 100) / 100;

/** the highest places where a hand is beside the head, not in front of it or behind it: { near: { at: [a, b], up }, far }; null = it gets over the head */
function handsHigh(rig, { A, L }) {
  const h = R.posePlacements(rig, {}).map.get("head"), fk = R.forwardKinematics(rig, {}), out = {};
  if (!h?.spr?.rgba) return null;
  const { spr } = h, by = 0.11 * L, solid = (x, y) => { const X = Math.floor(x - h.x), Y = Math.floor(y - h.y); return X >= 0 && Y >= 0 && X < spr.w && Y < spr.h && spr.rgba[(Y * spr.w + X) * 4 + 3] >= 128; };
  const covered = (x, y) => [0, 1, 2, 3, 4, 5, 6, 7].some(k => solid(x + by * Math.cos(k * Math.PI / 4), y + by * Math.sin(k * Math.PI / 4))) || solid(x, y);
  for (const [side, id] of [["near", "arm_front_upper"], ["far", "arm_back_upper"]]) {
    const S = fk[id], sin = d => Math.sin(d * Math.PI / 180), cos = d => Math.cos(d * Math.PI / 180);
    if (!S) continue;
    let best = null;
    // (the body leaning or turning its shoulders a little doesn't matter much: a round number is enough)
    for (let a = 40; a <= 180; a += 10) for (let b = 0; b <= 90; b += 10) {
      const x = S.x + 0.5 * A * (sin(a) + sin(a + b)), y = S.y + 0.5 * A * (cos(a) + cos(a + b));
      if (x < S.x || covered(x, y)) continue;
      const v = S.y - y + 0.15 * (x - S.x);
      if (!best || v > best.v) best = { v, at: [a, b], over: y < h.y };
    }
    if (best?.over) return null;
    if (best) out[side] = { at: best.at, up: best.v - (S.y - (fk.arm_front_upper?.y ?? S.y)) };
  }
  return Object.keys(out).length ? out : null;
}

/** a figure in plain numbers (units of motion.js: L = the hips above the ground), so the model knows what fits: → { bodyName, lines: [English] } */
export function figureFacts(rig, { weapon = null } = {}) {
  const kind = kindOf(rig);
  if (kind.id !== "human") return { bodyName: kind.name, lines: [`${Math.round(R.restInfo(rig).height)} pixels high, a figure of the kind "${kind.name}"`] };
  const u = M.motionUnits(rig), { L, A } = u, fk = R.forwardKinematics(rig, {}), rest = R.restInfo(rig), hipY = rest.by + 1 - L, trunk = fk.head ? Math.max(0, hipY - fk.head.y) / L : 0.7, above = Math.max(0, u.height / L - 1), head = Math.max(0, above - trunk), lines = [];
  lines.push(`${Math.round(u.height)} pixels high. L is ${r2(L / u.height)} of its height (a grown-up: 0.5)`);
  lines.push(`Above the hips: ${r2(trunk)} L to the neck, then a head of ${r2(head)} L${head / (1 + above) > 0.28 ? ": a big head on a short body, so show things with the whole body too (hips, lean), not with the arms alone" : ""}`);
  const top = r2(Math.max(0.5, above - 0.85)), half = r2(top * 0.6);
  lines.push(`A flip on this figure, all in one place (backward; forward = turn and x the other way round): 1. crouch, hips y -0.3. 2. push off: hips y 0.05, stretched, feet "rest". 3. in the air, EVERY keyframe with "air": true, ease "linear", legs pulled up (foot [0.15, 0.5]): turn -90 at hips y ${half}, turn -180 at y ${top} (lower and the head is in the ground), turn -270 at y ${half}. 4. landing: turn -360, no "air", hips y -0.3, feet "rest". 5. come up, or go on with a kick or strike from there: first land, then kick (a leg that is still pulled up can't be seen kicking)`);
  if (u.nearArm) lines.push(`Its arms are ${r2(A / L)} L long, the shoulders are ${r2(1 + (fk.arm_front_upper ? Math.max(0, hipY - fk.arm_front_upper.y) / L : trunk * 0.9))} L above the ground`);
  const high = Object.entries(handsHigh(rig, u) || {}).sort((a, b) => b[1].up - a[1].up), [best, other] = high;
  if (best) lines.push(`Its hands don't get over its head. For waving, cheering, pointing up or casting use the ${best[0].toUpperCase()} arm, in front of the face: up to about [${best[1].at.join(", ")}] the hand is seen well, so wave between that and [${best[1].at[0] - 60}, ${best[1].at[1]}]. Higher or with a more bent elbow ${best[0] === "far" ? "it is hidden behind the head" : "it covers the face"}${other ? `. The ${other[0]} hand is seen only up to [${other[1].at.join(", ")}]${other[0] === "near" ? ", above that it covers the face" : ""}` : ""}. (Winding up with a weapon may go behind the head: the weapon is seen)`);
  if (u.robe) lines.push("It wears a robe or gown down to the ground: the legs are hidden, only the shoes show. Kicks and knees can't be seen. Use hips, lean, turn and arms");
  else {
    if (!u.farLeg) lines.push("Its far leg is hidden behind the near one");
    if (!u.feet) lines.push("Feet and shins are one piece: pitch does little");
  }
  if (!u.farArm) lines.push("Its far arm is hidden behind the body: what matters must be done by the near one");
  const loose = [u.cape && "a cape or long hair", u.skirt && !u.robe && "a skirt or long coat"].filter(Boolean);
  if (loose.length) lines.push(`It wears ${loose.join(" and ")}, which swings by itself`);
  if (u.held) lines.push(`Its picture holds ${u.held.what === "pole" ? "a staff or spear" : u.held.what === "blade" ? "a sword or the like" : "something (a shield, a bag …)"} in the ${u.held.hand} hand. It moves with that hand${u.held.what === "thing" ? "" : weapon ? "" : "; `weapon` gives its direction when needs is \"weapon\""}`);
  if (weapon) lines.push(`It holds a weapon in the near hand${weapon.name ? ` ("${String(weapon.name).replace(/["\s]+/g, " ").slice(0, 30)}")` : ""}, about ${r2(Math.max(weapon.grip.x, weapon.w - weapon.grip.x, weapon.grip.y, weapon.h - weapon.grip.y) * 1.2 / L)} L long`);
  else if (!u.held) lines.push("Its hands are empty");
  return { bodyName: kind.name, lines };
}

/** built-in scripts that show the format: one of the same sort (best one whose name says something of the request), one that turns over, one that loops */
function examplesFor(dataDir, body, kind, armed, text) {
  const all = listMotions(dataDir, body, true).filter(i => i.key.startsWith("preset:")).map(i => i.motion), out = [], says = (m, k) => m.keys.some(q => q[k]);
  const words = new Set([...text].filter(c => /\p{Script=Han}/u.test(c) && !"的了再一下个着和出去往地在来又把被然后".includes(c))), near = m => [...new Set(m.name + m.about)].filter(c => words.has(c)).length + 2 * [...new Set(m.name)].filter(c => words.has(c)).length, fits = m => (!m.needs || m.needs === (armed ? "weapon" : "bare") ? 1 : 0);
  const take = (...tests) => { for (const f of tests) { const m = all.filter(m => !out.includes(m) && f(m)).sort((a, b) => fits(b) - fits(a) || near(b) - near(a) || b.keys.length - a.keys.length)[0]; if (m) { out.push(m); return; } } };
  take(m => m.kind === kind, m => near(m) > 2, m => !m.loop);
  take(m => says(m, "turn"), m => says(m, "air") && !m.loop, m => near(m) > 0);
  if (kind === "move" || kind === "idle") take(m => m.hit?.length, m => !m.loop); else take(m => near(m) > 2, m => m.kind === "move");
  return out;
}

// ─── the VFX workbench's AI ────────────────────────────────────────────────────

const OFF = "特效工作台没开，AI 用的是它配好的通道（用 start.cmd 会两个一起开）", OLD = "特效工作台还不会做动作（要和像素工作台一起更新、重新启动）";
const configUrl = ctx => { const u = new URL(ctx.vfxUrl); u.searchParams.set("pp-ai", "1"); return u.href; };

let known = null;   // the last answer: while a motion is being made the page asks every second, and the VFX server would look for programs on the disk each time
async function status(ctx, fresh = true) { return !fresh && known ? known : (known = await askStatus(ctx)); }
async function askStatus(ctx) {
  let r, j;
  try { r = await fetch(new URL("/api/pp/ai/motion", ctx.vfxUrl), { redirect: "error", signal: AbortSignal.timeout(15000) }); } catch { return { ready: false, off: true, why: OFF }; }
  try { j = await r.json(); } catch { j = null; }
  if (!r.ok || !j?.ok) return { ready: false, old: true, why: OLD };
  const s = v => String(v || "").slice(0, 200);
  return { ready: Boolean(j.ready), channel: s(j.channel), model: s(j.model), label: s(j.label), why: s(j.why) };
}

/** one question to the model: → { json, problem, text, model } */
async function ask(ctx, job, signal, onProgress) {
  let r;
  try { r = await fetch(new URL("/api/pp/ai/motion", ctx.vfxUrl), { method: "POST", redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify(job), signal }); } catch (err) { throw signal.aborted ? fail(499, "已取消", { cancelled: true }) : fail(503, OFF, { off: true }); }
  const wrong = j => fail([400, 409, 422, 429, 502, 504].includes(j?.status || r.status) ? j?.status || r.status : 502, /[一-鿿]/.test(j?.error || "") ? j.error : OLD, j?.setup ? { setup: true, configUrl: configUrl(ctx) } : j?.timeout ? { timeout: true } : {});
  if (!r.ok) throw wrong(await r.json().catch(() => null));
  let buf = "", size = 0, last = null;
  const dec = new TextDecoder();
  const line = s => { if (!s.trim()) return; let j; try { j = JSON.parse(s); } catch { return; } if (j.type === "progress") onProgress(j); else if (j.type === "result") last = j; };
  try {
    for await (const c of r.body) {
      if ((size += c.length) > 4 * 1024 * 1024) throw fail(502, "AI 的回答太大了");
      const parts = (buf + dec.decode(c, { stream: true })).split("\n");
      buf = parts.pop();
      parts.forEach(line);
    }
    line(buf);
  } catch (err) { if (err.status) throw err; throw signal.aborted ? fail(499, "已取消", { cancelled: true }) : fail(502, "特效工作台中途断开了，再试一次"); }
  if (!last) throw fail(502, "特效工作台中途断开了，再试一次");
  if (!last.ok) throw wrong(last);
  return { json: last.json && typeof last.json === "object" ? last.json : null, problem: String(last.problem || ""), text: String(last.text || ""), model: String(last.model || "").slice(0, 200) };
}

/** what he is told: only what he can see and do something about (the numbers are the AI's business, and are put right anyway) */
function notesFor(motion, wrong, seen) {
  const out = [];
  if (motion.keys.length < 2) out.push("这个动作几乎不动，换个说法再做一次");
  else if (wrong.some(p => !/hit/.test(p))) out.push("AI 写的有几处不合理，已经自动改好了。看着哪里不对，就接着说要怎么改");
  if (motion.kind === "attack" && !motion.hit?.length) out.push("没写第几帧打中，加特效的时候自己选一帧");
  if (seen.some(p => /^循环/.test(p))) out.push("最后一帧和第一帧接不上，循环的时候会跳一下。可以接着说「首尾要接上」");
  if (seen.some(p => /悬在空中/.test(p))) out.push("有几帧脚没踩到地。可以接着说「脚要踩在地上」");
  return out;
}

/** an answer → { motion, problems: for the AI, notes: for him }: what can be used of it on this figure */
export async function judge(json, { rig, kind, weapon, sort, text }) {
  const given = { ...json, format: "motion/1", body: kind.id, kind: KINDS.includes(json.kind) ? json.kind : sort, name: typeof json.name === "string" && json.name.trim() ? json.name : text.slice(0, 12) };
  const { motion, problems } = M.cleanMotion(given, kind);
  if (!motion) return { motion: null, problems: problems.length ? problems : ["动作脚本的内容不对"] };
  try {
    const anim = await worked("motion", rig, motion, weapon);
    if (!anim?.frames?.length) return { motion: null, problems: ["算不出画面"] };
    // (script: only what the one who wrote it can change. Everything that goes back to the AI is another request he pays for)
    const seen = await worked("judged", rig, anim, { script: true });
    return { motion, problems: [...problems, ...seen], notes: notesFor(motion, problems, seen) };
  } catch (err) { console.error(err); return { motion: null, problems: [...problems, `在这个人物上算不出来：${String(err.message).slice(0, 120)}`] }; }
}

const busy = new Map();   // asset id → { round, stage, chars, since }: one at a time for each character
const stateText = s => `${s.round > 1 ? `第 ${s.round - 1} 次修改：` : ""}${s.stage === "checking" ? "正在检查动作" : s.stage === "writing" ? `AI 正在写动作（${s.chars} 个字）` : "AI 正在想怎么动"}`;

/** what the VFX server is asked for (it makes the prompt of it): the request b of a page for this figure */
export function motionJob(dataDir, { rig, kind, weapon }, b) {
  const text = String(b.text || "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  if (!text) throw fail(400, "先写一句要什么动作，比如「往后空翻再一脚踢出去」");
  const from = b.from ? M.cleanMotion({ ...b.from, body: kind.id }, kind).motion : null, sort = from?.kind || (KINDS.includes(b.kind) ? b.kind : KIND_OF[b.action] || "other");
  if (b.from && !from) throw fail(400, "要改的那个动作读不出来，直接说要什么重新做一个");
  return {
    text, kind: sort, body: kind.id, facts: quick("facts", rig, weapon), examples: examplesFor(dataDir, kind.id, sort, Boolean(weapon), text), from,
    before: (Array.isArray(b.before) ? b.before : []).filter(s => typeof s === "string").map(s => s.slice(0, MAX_TEXT)).slice(-6),
    ...(kind.id === "human" ? {} : { parts: rig.parts.map(p => ({ id: p.id, name: kind.info.get(p.id)?.name || p.id, parent: p.parent || null })) })
  };
}

async function makeMotion(ctx, id, b, state, signal) {
  const who = await (await import("./rig-routes.mjs")).figureOf(ctx, id), { rig, kind, weapon } = who, job = await calmly(() => motionJob(ctx.DATA_DIR, who, b)), { text } = job;
  const tries = [], t0 = Date.now();
  let best = null, model = "", said = "", rounds = 0, note = "";
  for (let round = 1; round <= 3; round++) {
    Object.assign(state, { round, stage: "thinking", chars: 0 });
    let a;
    try { a = await ask(ctx, { ...job, tries }, signal, p => { state.stage = p.stage === "writing" ? "writing" : "thinking"; state.chars = Number(p.chars) || 0; }); } catch (err) {
      if (signal.aborted || !best) throw err;
      note = `AI 改到一半没成（${err.message}），给你的是前一次的`;
      break;
    }
    rounds = round; model = a.model;
    state.stage = "checking";
    const got = a.json ? await judge(a.json, { rig, kind, weapon, sort: job.kind, text }) : { motion: null, problems: [a.problem || "回答里没有动作脚本"] };
    if (got.motion && (!best || got.problems.length < best.problems.length)) best = got;
    if (best && !best.problems.length) break;
    // words instead of a script, twice: it doesn't want to
    const talk = !a.json && !a.text.includes("{");
    if (talk) { if (said) break; said = a.text; }
    tries.push({ answer: a.text, problems: got.problems });
    if (Date.now() - t0 > ENOUGH_MS) break;
  }
  if (!best) throw fail(422, said ? "AI 没有给动作，只回了话（换个说法试试）" : `AI 做的动作用不了：${tries.at(-1)?.problems[0] || "内容不对"}（再试一次，或者换个说法）`, { said: (said || "").replace(/\s+/g, " ").trim().slice(0, 300), problems: tries.at(-1)?.problems || [] });
  return { ok: true, motion: best.motion, problems: [...best.notes, ...(note ? [note] : [])], model, rounds, seconds: Math.round((Date.now() - t0) / 1000) };
}

// ─── routes ────────────────────────────────────────────────────────────────────

/** this page, or a program on this computer (no Origin); a name that isn't this computer's own could be anybody's */
function ownOrigin(req) {
  const o = req.headers.origin;
  if (o === undefined) return true;
  try { const u = new URL(o); return u.host === req.headers.host && /^(localhost|\[::1\]|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname); } catch { return false; }
}

export async function handleMotionApi(req, res, url, ctx) {
  const { sendJson, store } = ctx, m = req.method || "GET", p = url.pathname, q = url.searchParams;
  const bad = err => ({ ok: false, ...(err.more || {}), error: err.message || String(err) });
  try {
    if (m !== "GET") {
      if (!ownOrigin(req)) throw fail(403, "别的网页不能用");
      if (m === "POST" && !/^application\/json\b/i.test(req.headers["content-type"] || "")) throw fail(415, "要用 JSON");
    }
    if (p === "/api/motions" && m === "GET") {
      const body = q.get("body") || null;
      if (body && !isKind(body)) throw fail(400, "不认识这种体型");
      sendJson(res, 200, { ok: true, items: listMotions(ctx.DATA_DIR, body, q.get("full") === "1") });
      return true;
    }
    if (p === "/api/motions" && m === "POST") { sendJson(res, 200, { ok: true, ...saveMotion(ctx.DATA_DIR, (await ctx.readJsonBody(req, MAX_SCRIPT))?.motion) }); return true; }
    if (p === "/api/motions/ai" && m === "GET") {
      const s = busy.get(q.get("rigId") || "");
      sendJson(res, 200, { ok: true, ...await status(ctx, !s), configUrl: configUrl(ctx), ...(s ? { busy: { round: s.round, text: stateText(s), seconds: Math.round((Date.now() - s.since) / 1000) } } : {}) });
      return true;
    }
    if (p === "/api/motions/ai" && m === "POST") {
      const b = (await ctx.readJsonBody(req, 2 * MAX_SCRIPT)) || {}, id = String(b.rigId || "");
      if (!ASSET_ID.test(id) || !store.readAsset(id)) throw fail(404, "找不到这个人物");
      if (busy.has(id)) throw fail(409, "这个人物已经有一个动作正在做，等它做完或者先取消", { busy: true });
      const state = { round: 1, stage: "thinking", chars: 0, since: Date.now() }, stop = new AbortController();
      busy.set(id, state);
      // hanging up (取消, the window closed) stops the model too
      res.on("close", () => { if (!res.writableEnded) stop.abort(); });
      const beat = setInterval(() => {
        if (Date.now() - state.since < QUIET_MS || res.destroyed) return;
        if (!res.headersSent) res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.write(" ");
      }, 15000);
      let out, code = 200;
      try {
        const st = await status(ctx);
        if (st.off) throw fail(503, st.why, { off: true });
        if (!st.ready) throw st.old ? fail(502, st.why) : fail(400, st.why, { setup: true, configUrl: configUrl(ctx) });
        out = await makeMotion(ctx, id, b, state, stop.signal);
      } catch (err) { if (!err.status) console.error(err); out = bad(err); code = err.status || 500; } finally { clearInterval(beat); busy.delete(id); }
      if (res.destroyed) return true;
      if (res.headersSent) res.end(JSON.stringify(out)); else sendJson(res, code, out);
      return true;
    }
    const key = (() => { try { return decodeURIComponent(p.slice("/api/motions/".length)); } catch { return ""; } })();
    if (p.startsWith("/api/motions/") && m === "PATCH") {
      const file = path.join(mineDir(ctx.DATA_DIR), `${key.slice(5)}.json`), name = String((await ctx.readJsonBody(req, MAX_SCRIPT))?.name || "").trim().slice(0, 40);
      if (!isMotionKey(key) || !key.startsWith("mine:")) throw fail(403, "自带的动作不能改名。复制一份就能改");
      if (!name) throw fail(400, "名字不能是空的");
      if (!fs.existsSync(file)) throw fail(404, "这个动作已经没有了", { gone: true });
      const src = JSON.parse(fs.readFileSync(file, "utf8")), tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ ...src, name }, null, 2), "utf8"); patient(() => fs.renameSync(tmp, file)); cache.delete(file);
      sendJson(res, 200, { ok: true, before: src.name || "" });
      return true;
    }
    if (p.startsWith("/api/motions/") && (m === "GET" || m === "DELETE")) {
      if (!isMotionKey(key)) throw fail(400, "动作的名字不对");
      if (m === "DELETE") {
        if (!key.startsWith("mine:")) throw fail(403, "自带的动作不能删");
        const file = path.join(mineDir(ctx.DATA_DIR), `${key.slice(5)}.json`);
        if (!fs.existsSync(file)) throw fail(404, "这个动作已经没有了", { gone: true });
        const name = path.basename(file), bin = boxUp(ctx, "motions", { name: readMotion(ctx.DATA_DIR, key)?.name || key.slice(5), file: name }, box => patient(() => fs.copyFileSync(file, path.join(box, name))));
        patient(() => fs.rmSync(file)); cache.delete(file);
        sendJson(res, 200, { ok: true, bin });
        return true;
      }
      const body = q.get("body"), motion = readMotion(ctx.DATA_DIR, key, isKind(body) ? body : null);
      if (!motion) throw fail(404, "这个动作已经没有了", { gone: true });
      sendJson(res, 200, { ok: true, key, motion });
      return true;
    }
  } catch (err) {
    if (!err.status) console.error(err);
    if (!res.headersSent) sendJson(res, err.status || 500, bad(err)); else res.end();
    return true;
  }
  return false;
}
