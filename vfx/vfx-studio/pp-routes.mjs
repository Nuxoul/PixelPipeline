/**
 * PixelPipeline routes for VFX Studio (not part of upstream anormal-vfx-pix).
 *   POST /api/pp/export/engine   { file, options }  → writes projects/exports/<name>/<target>/...
 *   POST /api/pp/open-folder     { relDir }         → opens a folder under projects/ in the OS file browser
 *   POST /api/pp/models          { provider, baseUrl, apiKey?, anthropicVersion? } → model ids of an OpenAI / Anthropic compatible service
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { runEngineExport } from "./sdk/export/node-export.mjs";
import { safeBaseName, ENGINE_TARGETS } from "./sdk/export/engine-export.js";
import { readAiConfig } from "./ai/generator.mjs";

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

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export async function handlePixelPipelineApi({ req, res, pathname, method, readJsonBody, sendJson, projectsDir, buildServerRegistry }) {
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
      const r = runEngineExport({ file, registry, options, outDir });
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

  if (pathname === "/api/pp/open-folder" && method === "POST") {
    const body = await readJsonBody(req);
    const full = path.resolve(projectsDir, String(body?.relDir || ""));
    if (!isInside(projectsDir, full) || !fs.existsSync(full)) {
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
