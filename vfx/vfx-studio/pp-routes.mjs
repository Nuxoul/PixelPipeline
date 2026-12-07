/**
 * PixelPipeline routes for VFX Studio (not part of upstream anormal-vfx-pix).
 *   POST /api/pp/export/engine   { file, options }  → writes projects/exports/<name>/<target>/...
 *   POST /api/pp/open-folder     { relDir }         → opens a folder under projects/ in the OS file browser
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { runEngineExport } from "./sdk/export/node-export.mjs";
import { safeBaseName, ENGINE_TARGETS } from "./sdk/export/engine-export.js";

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
