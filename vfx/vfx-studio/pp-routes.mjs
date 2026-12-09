/**
 * PixelPipeline routes for VFX Studio (not part of upstream anormal-vfx-pix).
 *   POST /api/pp/export/engine   { file, options }  → writes projects/exports/<name>/<target>/...
 *   POST /api/pp/open-folder     { relDir }         → opens a folder under projects/ in the OS file browser; { exports: true } → the export folder of the settings
 *   POST /api/pp/models          { provider, baseUrl, apiKey?, anthropicVersion? } → model ids of an OpenAI / Anthropic compatible service
 * For the pixel workbench (effects on skeleton animations, docs/动画特效-接口约定.md; the work is in sdk/export/pp-effects.mjs):
 *   GET  /api/pp/effects         → { ok, items }          every effect: the built-in ones and his own
 *   GET  /api/pp/clip?key=       → { ok, key, v, … }      one effect as a strip of cells
 *   GET  /api/pp/sound?key=      → wav (404 = it makes no sound)
 *   POST /api/pp/effects/new     { from: key | null, name? } → { ok, item }   a copy he can change, never over an existing file
 * For other AIs, through the MCP server (docs/MCP-接口约定.md; ai/pp-effect-form.mjs: they write a short form, data only, no code):
 *   GET  /api/pp/mcp/guide       → { ok, text }           GET /api/pp/mcp/effect?key= → { ok, key, name, own, rev, form }
 *   POST /api/pp/mcp/try         { form, change? }        → the clip, problems, hints; nothing is saved
 *   POST /api/pp/mcp/save        { form, change?, replace?: { key, rev } } → { ok, item, rev, undo }
 *   GET / POST /api/pp/mcp/undo  the last change / take back { undo }
 *   GET / POST /api/pp/mcp/assets/… effect modules (code) written by another AI (pp-assets.mjs)
 *   GET / POST /api/pp/lists/…      names, copies and the bin for every list of the page (pp-lists.mjs)
 *   GET / POST /api/pp/mcp/files/…  files, folders, shapes, export, MP4 (pp-files.mjs)
 * Skeleton motions by AI, for the pixel workbench too (docs/动作库-接口约定.md; ai/pp-motion.mjs). It uses the AI channel set up in this workbench; keys stay here:
 *   GET  /api/pp/ai/motion       → { ok, ready, channel, model, label, why }
 *   POST /api/pp/ai/motion       { text, kind, body, facts, examples, from, before, tries, parts } → lines of JSON: { type: "progress", stage, chars },
 *                                { type: "ping" }, at last { type: "result", ok, json, problem, text, model } or { type: "result", ok: false, status, error }.
 *                                Hanging up stops the model
 */
import { handleFiles } from "./pp-files.mjs";
import { handleLists } from "./pp-lists.mjs";
import { handleAssets } from "./pp-assets.mjs";
import { cardBin, exportFolder } from "./pp-host.mjs";
import { handleAiAssets } from "./ai/pp-sandbox/routes.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { runEngineExport } from "./sdk/export/node-export.mjs";
import { safeBaseName, ENGINE_TARGETS } from "./sdk/export/engine-export.js";
import { readAiConfig } from "./ai/generator.mjs";
import { listEffects, effectClip, effectSound, newEffect, guide, effectForm, tryForm, saveForm, lastUndo, undoForm } from "./sdk/export/pp-effects.mjs";
import { motionAiStatus, askMotion } from "./ai/pp-motion.mjs";

// @section models | 拉模型列表（OpenAI: GET {base}/models；Anthropic: GET {base}/v1/models）
function modelUrls(provider, baseUrl) {
  let b = String(baseUrl || "").trim().replace(/\/+$/, "");
  b = b.replace(/\/(chat\/completions|responses|images\/generations|messages)$/i, "").replace(/\/v1\/messages$/i, "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(b)) return [];
  if (provider === "anthropic") {
    const root = b.replace(/\/v1$/i, "");
    return [`${root}/v1/models?limit=1000`, `${b}/models?limit=1000`];
  }
  return /\/v\d+[a-z]*$/i.test(b) ? [`${b}/models`] : [`${b}/models`, `${b}/v1/models`];
}

async function fetchModelIds({ provider, baseUrl, apiKey, anthropicVersion }) {
  const urls = [...new Set(modelUrls(provider, baseUrl))];
  if (!urls.length) throw new Error("接口地址要以 http:// 或 https:// 开头");
  const headers = provider === "anthropic"
    ? { "x-api-key": apiKey, "anthropic-version": anthropicVersion || "2023-06-01", Authorization: `Bearer ${apiKey}` }
    : { Authorization: `Bearer ${apiKey}` };
  let lastErr = "";
  for (const url of urls) {
    let r;
    try {
      r = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(20000) });
    } catch (e) {
      lastErr = `连不上 ${new URL(url).host}：${e?.cause?.code || e?.message || e}`;
      continue;
    }
    const text = await r.text();
    if (!r.ok) {
      let msg = text.slice(0, 300);
      try { const j = JSON.parse(text); msg = j?.error?.message || j?.message || msg; } catch {}
      lastErr = `HTTP ${r.status}：${msg}`;
      if (r.status === 404 || r.status === 405) continue;
      throw new Error(lastErr);
    }
    let j;
    try { j = JSON.parse(text); } catch { lastErr = "返回的不是 JSON（地址可能不对）"; continue; }
    const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : Array.isArray(j) ? j : null;
    if (!list) { lastErr = "返回里没有模型列表（data / models）"; continue; }
    const models = list
      .map(m => (typeof m === "string" ? { id: m } : { id: m?.id || m?.name, owner: m?.owned_by || m?.owner || "", name: m?.display_name || "" }))
      .filter(m => m.id)
      .map(m => ({ ...m, id: String(m.id).replace(/^models\//, "") }));
    return { url, models };
  }
  throw new Error(lastErr || "取不到模型列表");
}

/** asked by this page, by the pixel workbench's server (no Origin) or by somebody else? A name that isn't this computer's own could be anybody's */
function ownOrigin(req) {
  const o = req.headers.origin;
  if (o === undefined) return true;
  try { const u = new URL(o); return u.host === req.headers.host && /^(localhost|\[::1\]|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname); } catch { return false; }
}

async function motionRoute({ req, res, method, readJsonBody, sendJson }) {
  if (!ownOrigin(req)) return sendJson(res, 403, { ok: false, error: "别的网页不能用" });
  if (method === "GET") return sendJson(res, 200, { ok: true, ...motionAiStatus() });
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) return sendJson(res, 415, { ok: false, error: "要用 JSON" });
  const job = await readJsonBody(req, 512 * 1024);
  if (!job || typeof job !== "object" || typeof job.text !== "string" || !job.text.trim()) return sendJson(res, 400, { ok: false, error: "先写一句要什么动作" });
  const st = motionAiStatus();
  if (!st.ready) return sendJson(res, 400, { ok: false, setup: true, error: st.why });
  const stop = new AbortController(), line = o => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  line({ type: "progress", stage: "thinking", chars: 0 });
  const beat = setInterval(() => line({ type: "ping" }), 10000);
  res.on("close", () => { clearInterval(beat); if (!res.writableEnded) stop.abort(); });
  try { line({ type: "result", ok: true, ...await askMotion(job, { signal: stop.signal, onProgress: e => line({ type: "progress", ...e }) }) }); } catch (err) {
    if (!err.status) console.error(err);
    line({ type: "result", ok: false, status: err.status || 500, ...(err.more || {}), error: err.message || String(err) });
  }
  clearInterval(beat);
  res.end();
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export async function handlePixelPipelineApi({ req, res, pathname, method, readJsonBody, sendJson, projectsDir, buildServerRegistry, encodeFramesToMp4, exportDir }) {
  if (await handleAiAssets({ req, res, pathname, method, readJsonBody, sendJson, projectsDir })) return true;
  if (pathname === "/api/pp/export/engine" && method === "POST") {
    const body = await readJsonBody(req);
    const file = body?.file;
    if (!file || typeof file !== "object") {
      sendJson(res, 400, { ok: false, error: "缺少特效数据" });
      return true;
    }
    const options = body?.options && typeof body.options === "object" ? body.options : {};
    const name = safeBaseName(options.exportName || file.name || "vfx");
    const exportsRoot = path.join(projectsDir, "exports");
    const outDir = path.resolve(exportsRoot, name);
    if (!isInside(exportsRoot, outDir)) {
      sendJson(res, 400, { ok: false, error: "导出名不合法" });
      return true;
    }
    // clear the target folders we are about to rewrite, so old files from a previous export don't linger
    const targets = (Array.isArray(options.targets) ? options.targets : []).filter(t => ENGINE_TARGETS.includes(t));
    for (const t of targets) {
      const d = path.join(outDir, t);
      if (isInside(exportsRoot, d) && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    }
    try {
      const registry = await buildServerRegistry();
      const r = await runEngineExport({ file, registry, options, outDir });
      sendJson(res, 200, {
        ok: true,
        outDir: r.outDir,
        relDir: path.relative(projectsDir, r.outDir).replace(/\\/g, "/"),
        files: r.files,
        summary: r.summary
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/pp/models" && method === "POST") {
    const body = await readJsonBody(req);
    const provider = body?.provider === "anthropic" ? "anthropic" : "openai";
    const saved = readAiConfig();
    const savedUrl = provider === "anthropic" ? saved.anthropicBaseUrl : saved.baseUrl;
    const baseUrl = String(body?.baseUrl || "").trim() || savedUrl;
    let apiKey = String(body?.apiKey || "").trim();
    if (!apiKey || apiKey === "••••••••") {
      // the saved key is only reused for the host it was saved with
      const host = u => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };
      if (host(baseUrl) && host(baseUrl) === host(savedUrl)) apiKey = provider === "anthropic" ? saved.anthropicApiKey : saved.apiKey;
    }
    if (!apiKey) {
      sendJson(res, 400, { ok: false, error: "先填 API Key" });
      return true;
    }
    try {
      const r = await fetchModelIds({ provider, baseUrl, apiKey, anthropicVersion: body?.anthropicVersion || saved.anthropicVersion });
      sendJson(res, 200, { ok: true, url: r.url, models: r.models });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/pp/ai/motion" && (method === "GET" || method === "POST")) {
    try { await motionRoute({ req, res, method, readJsonBody, sendJson }); } catch (err) { if (!res.headersSent) sendJson(res, err.status || 500, { ok: false, error: err.message || String(err) }); else res.end(); }
    return true;
  }

  if (pathname.startsWith("/api/pp/mcp/")) {
    const key = new URL(req.url, "http://127.0.0.1").searchParams.get("key") || "", what = `${method} ${pathname.slice("/api/pp/mcp/".length)}`;
    try {
      if (!ownOrigin(req)) throw Object.assign(new Error("别的网页不能用"), { status: 403 });
      if (method === "POST" && !/^application\/json\b/i.test(req.headers["content-type"] || "")) throw Object.assign(new Error("要用 JSON"), { status: 415 });
      const b = method === "POST" ? (await readJsonBody(req, 512 * 1024)) || {} : null;
      const files = pathname.startsWith("/api/pp/mcp/files/") ? await handleFiles(method, pathname.slice("/api/pp/mcp/files/".length), b || Object.fromEntries(new URL(req.url, "http://127.0.0.1").searchParams), projectsDir, { encodeFramesToMp4 }) : null;
      const assets = pathname.startsWith("/api/pp/mcp/assets/") ? await handleAssets(method, pathname.slice("/api/pp/mcp/assets/".length), b || Object.fromEntries(new URL(req.url, "http://127.0.0.1").searchParams), projectsDir) : null;
      const out = files || assets ? files || assets : what === "GET guide" ? await guide(projectsDir) : what === "GET effect" ? effectForm(key, projectsDir) : what === "POST try" ? await tryForm(b, projectsDir) : what === "POST save" ? await saveForm(b, projectsDir) : what === "GET undo" ? { last: lastUndo(projectsDir) } : what === "POST undo" ? undoForm(b, projectsDir) : null;
      if (!out) return false;
      sendJson(res, 200, { ok: true, ...out });
    } catch (err) {
      if (!err.status) console.error(err);
      sendJson(res, err.status || 500, { ok: false, ...(err.more || {}), error: err.message || String(err) });
    }
    return true;
  }

  if (await handleLists({ req, res, pathname, method, readJsonBody, sendJson, projectsDir })) return true;

  // reference cards that were deleted (DELETE /api/cards?id= → { bin })
  if (pathname === "/api/pp/cards/bin" && method === "GET") { sendJson(res, 200, cardBin(projectsDir).list()); return true; }
  if (pathname === "/api/pp/cards/restore" && method === "POST") {
    try { sendJson(res, 200, cardBin(projectsDir).restore((await readJsonBody(req))?.bin)); } catch (err) { sendJson(res, err.status || 500, { ok: false, error: err.message || String(err) }); }
    return true;
  }

  const effect = { "GET /api/pp/effects": 1, "GET /api/pp/clip": 1, "GET /api/pp/sound": 1, "POST /api/pp/effects/new": 1 }[`${method} ${pathname}`];
  if (effect) {
    const key = new URL(req.url, "http://127.0.0.1").searchParams.get("key") || "";
    try {
      if (pathname === "/api/pp/effects") sendJson(res, 200, { ok: true, items: await listEffects(projectsDir) });
      else if (pathname === "/api/pp/clip") sendJson(res, 200, { ok: true, ...await effectClip(key, projectsDir) });
      else if (pathname === "/api/pp/sound") {
        const { v, wav } = await effectSound(key, projectsDir);
        if (!wav) sendJson(res, 404, { ok: false, silent: true, error: "这个特效没有声音" });
        else { res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length, "Cache-Control": "no-store", "X-Effect-V": v }); res.end(wav); }
      } else {
        // (a form on some other website can't send JSON without asking first)
        if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) { sendJson(res, 415, { ok: false, error: "要用 JSON" }); return true; }
        sendJson(res, 200, { ok: true, item: await newEffect(await readJsonBody(req), projectsDir) });
      }
    } catch (err) {
      if (!err.status) console.error(err);
      sendJson(res, err.status || 500, { ok: false, ...(err.more || {}), error: err.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/pp/open-folder" && method === "POST") {
    const body = await readJsonBody(req);
    let full = path.resolve(projectsDir, String(body?.relDir || "")), allowed = isInside(projectsDir, full);
    if (body?.exports === true && exportDir) try { full = exportFolder(exportDir(), projectsDir); allowed = true; } catch { allowed = false; }
    if (!allowed || !fs.existsSync(full)) {
      sendJson(res, 400, { ok: false, error: "文件夹不存在" });
      return true;
    }
    const cmd = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    try {
      spawn(cmd, [full], { detached: true, stdio: "ignore" }).unref();
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
    return true;
  }

  return false;
}
