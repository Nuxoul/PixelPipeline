/**
 * 合批 as a job: a hundred characters take a minute or two. The page and the AI follow it, it can be stopped, and it doesn't fail because it takes long:
 * only a step that hasn't moved for STALL ms is ended (with what to do). One after the other: a second one waits.
 *   startAtlas(ctx, ids, options, { ready, shape }) → job, at once        ready: first make the characters' changes into animations (the page)
 *                                                                          shape(result) → what job.result is (MCP)
 *   atlasJob(id) → view or null      stopAtlas(id) → view or null      job.end: promise of the result (old callers)
 * ctx.atlas (server.mjs) = { packed(asset), effectsOf(assets), place(outDir, targets, tmp), tmpRoot }
 */
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { safeFileName } from "../shared/sprite-export.js";
import { ATLAS_TARGETS } from "../shared/atlas.js";
import { as, apart, turn } from "./heavy.mjs";
import { atlasBuilder, STOPPED } from "./atlas-build.mjs";

const STALL = +process.env.PP_ATLAS_STALL || 120000, KEEP = 30 * 60e3, READY_AT_ONCE = +process.env.PP_ATLAS_READY || 3;
const NAME = { generic: "通用", roblox: "Roblox", unity: "Unity", godot: "Godot" };
const jobs = new Map();
let line = Promise.resolve(), n = 0;

const view = j => ({ id: j.id, state: j.state, step: j.step, i: j.i, n: j.n, text: j.text, count: j.count, sec: Math.round((Date.now() - j.t0) / 100) / 10, ...(j.result ? { result: j.result } : {}), ...(j.error ? { error: j.error } : {}) });
export const atlasJob = id => (jobs.has(id) ? view(jobs.get(id)) : null);
export function stopAtlas(id) {
  const j = jobs.get(id);
  if (!j) return null;
  if (j.state === "waiting" || j.state === "running") { j.stop = true; j.kill?.(); if (j.state === "waiting") end(j, "stopped"); }
  return view(j);
}

/** what the page shows: one plain line */
function words(j, x) {
  const of = `第 ${x.i} / ${x.n}`;
  return x.step === "ready" ? `正在合批：${of} 个人物，先把改过的做成动画…`
    : x.step === "frames" ? `正在合批：${of} 个人物，读动画帧…`
    : x.step === "pack" ? (x.n ? `正在排小图：${x.i} / ${x.n} 张，已排满 ${x.pages} 张大图…` : "正在排小图…")
    : x.step === "data" ? `正在写 ${NAME[x.target] || x.target} 的切图数据…`
    : x.step === "pages" ? `正在出大图：${of} 张…`
    : x.step === "files" ? `正在写文件：${x.i} / ${x.n} 个…`
    : x.step === "place" ? "正在放进导出文件夹…" : j.text;
}
function tell(j, x) { j.step = x.step; j.i = x.i ?? 0; j.n = x.n ?? 0; j.text = words(j, x); j.moved = Date.now(); }
function end(j, state, more = {}) {
  if (j.state === "done" || j.state === "failed" || j.state === "stopped") return;
  Object.assign(j, { state, ...more });
  if (state === "stopped") j.text = "停下了，上次合批的文件没动";
  setTimeout(() => jobs.delete(j.id), KEEP).unref();
  j.settle();
}

export function startAtlas(ctx, ids, options, { ready = false, shape = null } = {}) {
  const j = { id: `atlas${Date.now().toString(36)}${++n}`, state: "waiting", step: "wait", i: 0, n: 0, text: "前面还有一个合批，等它好了就开始", count: ids.length, t0: Date.now(), moved: Date.now() };
  j.end = new Promise(ok => { j.settle = ok; }).then(() => { if (j.state === "done") return j.full; throw Object.assign(new Error(j.error || "合批停下了"), { status: j.state === "stopped" ? 499 : 500 }); });
  j.end.catch(() => null);
  jobs.set(j.id, j);
  for (const [k, x] of jobs) if (x !== j && !["waiting", "running"].includes(x.state) && jobs.size > 20) jobs.delete(k);
  const run = () => apart(() => as(false, () => go(ctx, j, ids, options, { ready, shape })));
  line = line.then(run, run);
  return j;
}

async function go(ctx, j, ids, options, { ready, shape }) {
  if (j.state !== "waiting") return;
  j.state = "running"; j.moved = Date.now();
  const tmp = path.join(ctx.atlas.tmpRoot, j.id);
  try {
    const { store } = ctx, A = ctx.atlas;
    if (ready) {
      // (characters as they are now: the pages have no button for it any more). Several at once; one with nothing changed is quick
      const list = ids.filter(id => store.readAsset(id)?.animations?.length && fs.existsSync(path.join(store.assetDir(id), "char", "work.json")));
      let done = 0;
      tell(j, { step: "ready", i: 0, n: list.length });
      const { makeReady } = await import("./ready.mjs");
      let next = 0;
      await Promise.all(Array.from({ length: READY_AT_ONCE }, async () => {
        while (!j.stop && next < list.length) { const id = list[next++]; await makeReady(ctx, id, { only: true }).catch(err => console.error(err)); tell(j, { step: "ready", i: ++done, n: list.length }); }
      }));
    }
    if (j.stop) throw new Error(STOPPED);
    const assets = (ids || []).map(id => store.readAsset(id)).filter(Boolean);
    if (!assets.length) throw Object.assign(new Error("没选素材"), { status: 400 });
    const name = String(options.name || "").trim() || "atlas", base = `atlas_${safeFileName(name)}`, outDir = path.join(store.paths.exports, base);
    if (!path.resolve(outDir).startsWith(path.resolve(store.paths.exports) + path.sep)) throw Object.assign(new Error("名字不合法"), { status: 400 });
    const targets = (options.targets || ATLAS_TARGETS).filter(t => ATLAS_TARGETS.includes(t));
    const { effects, notes } = options.frames === "first" ? { notes: [] } : await A.effectsOf(assets);
    fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    const r = await build(j, assets.map(a => () => A.packed(a)), { name, effects, options: { ...options, targets }, dir: tmp });
    if (j.stop) throw new Error(STOPPED);
    if (notes.length) r.summary.warnings = [...(r.summary.warnings || []), ...notes];
    tell(j, { step: "place" });
    await A.place(outDir, targets, tmp);
    const pngs = r.files.filter(f => f.endsWith(".png")), dirOf = f => f.slice(0, f.lastIndexOf("/")), enc = p => p.split("/").map(encodeURIComponent).join("/");
    const previews = pngs.filter(f => dirOf(f) === dirOf(pngs[0] || "")).map(f => `/data/exports/${enc(base)}/${enc(f)}`);
    j.full = { outDir, relDir: path.relative(ctx.DATA_DIR, outDir).replace(/\\/g, "/"), files: r.files, summary: r.summary, preview: previews[0] || null, previews };
    j.result = shape ? await shape(j.full) : j.full;
    j.text = "合批好了";
    end(j, "done");
  } catch (err) {
    if (j.stop || err.message === STOPPED) end(j, "stopped");
    else { console.error(err); end(j, "failed", { error: err.message || String(err) }); }
  } finally {
    j.kill = null;
    fs.rm(tmp, { recursive: true, force: true }, () => {});
  }
}

/** the frames and the pages: in a worker of its own (the server keeps answering); without one here, a piece at a time */
async function build(j, reads, job) {
  let w = null;
  try { w = new Worker(new URL("./atlas-worker.mjs", import.meta.url)); } catch (err) { console.error("atlas worker:", err.message); }
  if (w) {
    const r = await inWorker(j, w, reads, job);
    if (r !== NO_WORKER) return r;
  }
  if (j.stop) throw new Error(STOPPED);
  const b = atlasBuilder(x => tell(j, x), () => j.stop);
  for (const [i, read] of reads.entries()) { await turn(); await new Promise(r => setImmediate(r)); b.add(read()); tell(j, { step: "frames", i: i + 1, n: reads.length }); }
  return b.finish(job);
}

const NO_WORKER = Symbol("no worker");
function inWorker(j, w, reads, job) {
  return new Promise((ok, no) => {
    let up = false, over = false, timer = null;
    const done = (f, v) => { if (over) return; over = true; clearInterval(timer); j.kill = null; w.terminate().catch(() => {}); f(v); };
    j.kill = () => done(no, new Error(STOPPED));
    timer = setInterval(() => {
      if (Date.now() - j.moved > STALL) done(no, new Error(`合批卡住了：「${j.text.replace(/…$/, "")}」这一步 ${STALL >= 60000 ? `${Math.round(STALL / 60000)} 分钟` : `${Math.round(STALL / 1000)} 秒`}没有进展，已经停下，上次合批的文件没动。再点一次「开始合批」；还不行就少选一些人物分几次合。`));
    }, 1000);
    timer.unref?.();
    w.on("message", async m => {
      j.moved = Date.now();
      if (m.up) {
        up = true;
        tell(j, { step: "frames", i: 0, n: reads.length });
        // (one character read at a time: the server keeps answering in between)
        for (const read of reads) { if (over) return; await turn(); if (over) return; w.postMessage({ add: read() }); }
        if (!over) w.postMessage({ finish: job });
      } else if (m.added) tell(j, { step: "frames", i: m.added, n: reads.length });
      else if (m.say) tell(j, m.say);
      else if (m.done) done(ok, m.done);
      else if (m.error) done(no, new Error(m.error));
    });
    // a worker that doesn't start (its file missing …): here. One that dies on the way: most likely there wasn't enough memory
    w.on("error", err => { console.error("atlas worker:", err?.message || err); if (!up) done(ok, NO_WORKER); else done(no, new Error(/memory/i.test(String(err?.message)) ? `合批的时候内存不够，停下了（${reads.length} 个素材）。少选一些人物分几次合，或者「动画帧处理」选「只放第一帧」。上次合批的文件没动。` : `合批出错了：${err?.message || err}。上次合批的文件没动，再试一次。`)); });
    w.on("exit", code => { if (!over) { if (!up) done(ok, NO_WORKER); else done(no, new Error(`合批的时候内存不够，停下了（${reads.length} 个素材）。少选一些人物分几次合，或者「动画帧处理」选「只放第一帧」。上次合批的文件没动。`)); } void code; });
  });
}
