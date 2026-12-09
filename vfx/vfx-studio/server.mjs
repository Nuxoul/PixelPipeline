/**
 * VFX Studio HTTP Server (Web Dev & Self-Hosted Mode)
 * - Delegates all business routes cleanly to runtime-agnostic `createStudioHostHandlers`
 * - Preserves Windows EACCES/EADDRINUSE automatic port fallback
 * - Serves built React V2 UI (`ui-dist/`) at /app/
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioHostHandlers, isSubPath, pathsEqual } from "./host/core-handlers.mjs";
import { handlePixelPipelineApi } from "./pp-routes.mjs"; // PixelPipeline
import { letIn } from "./pp-own-page.mjs"; // PixelPipeline
// PixelPipeline: restarting from the page (pixel/lib/restart.mjs, shared with the pixel workbench; without that folder this server runs as it always did)
const ppLife = await import("../../pixel/lib/restart.mjs").then(m => m.createLife({ side: "vfx", root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..") }), () => null);

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS_DIR = path.join(DIR, "projects");
const TEMPLATES_DIR = path.join(DIR, "sdk", "templates");
const UI_DIST_DIR = path.join(DIR, "ui-dist");
const PORT = Number(process.env.PORT || 4180);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".woff2": "font/woff2"
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", err => reject(err));
  });
}

async function handleApi(handlers, req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || "GET";

  try {
    // PixelPipeline: engine export + helpers
    if (pathname.startsWith("/api/pp/") && await handlePixelPipelineApi({ req, res, pathname, method, readJsonBody, sendJson, projectsDir: PROJECTS_DIR, buildServerRegistry: handlers.buildServerRegistry, encodeFramesToMp4: handlers.encodeMp4, exportDir: () => handlers.getSettings().settings.exportDir })) return;

    if (pathname === "/api/fs/tree" && method === "GET") {
      return sendJson(res, 200, handlers.getTree());
    }
    if (pathname === "/api/fs/file" && method === "GET") {
      return sendJson(res, 200, handlers.readFile(urlObj.searchParams.get("path") || ""));
    }
    if (pathname === "/api/fs/file" && method === "PUT") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, handlers.writeFile(urlObj.searchParams.get("path") || "", body, { fresh: urlObj.searchParams.has("new") }));
    }
    if (pathname === "/api/fs/mkdir" && method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, handlers.mkdir(body?.path || ""));
    }
    if (pathname === "/api/fs/move" && method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, handlers.moveEntry(body?.from || "", body?.to || ""));
    }
    if (pathname === "/api/fs/entry" && method === "DELETE") {
      return sendJson(res, 200, handlers.deleteEntry(urlObj.searchParams.get("path") || ""));
    }
    if (pathname === "/api/templates" && method === "GET") {
      return sendJson(res, 200, handlers.listTemplates());
    }
    if (pathname === "/api/catalog" && method === "GET") {
      return sendJson(res, 200, handlers.getCatalog());
    }
    if (pathname === "/api/catalog" && method === "PUT") {
      return sendJson(res, 200, handlers.saveCatalog(await readJsonBody(req)));
    }
    if (pathname === "/api/shapes" && method === "GET") {
      return sendJson(res, 200, handlers.getShapes());
    }
    if (pathname === "/api/shapes" && method === "POST") {
      return sendJson(res, 200, handlers.saveShape(await readJsonBody(req)));
    }
    if (pathname === "/api/shapes" && method === "DELETE") {
      return sendJson(res, 200, handlers.deleteShape(urlObj.searchParams.get("id") || ""));
    }
    if (pathname === "/api/shapes/sketch-request" && method === "POST") {
      return sendJson(res, 200, handlers.saveSketchRequest(await readJsonBody(req)));
    }
    if (pathname === "/api/settings" && method === "GET") {
      return sendJson(res, 200, handlers.getSettings());
    }
    if (pathname === "/api/settings" && method === "PUT") {
      return sendJson(res, 200, handlers.saveSettings(await readJsonBody(req)));
    }
    if (pathname === "/api/export/save-local" && method === "POST") {
      return sendJson(res, 200, handlers.saveExportToDisk(await readJsonBody(req, 32 * 1024 * 1024)));
    }
    if (pathname === "/api/ai/config" && method === "GET") {
      return sendJson(res, 200, handlers.getAiConfig());
    }
    if (pathname === "/api/generated/source" && method === "GET") {
      const kind = urlObj.searchParams.get("kind") || "";
      const id = urlObj.searchParams.get("id") || "";
      const source = handlers.getGeneratedModuleSource(kind, id);
      if (!source) return sendJson(res, 404, { ok: false, error: "Generated source not found" });
      return sendJson(res, 200, { ok: true, source });
    }
    if (pathname === "/api/ai/config" && method === "PUT") {
      return sendJson(res, 200, handlers.saveAiConfig(await readJsonBody(req)));
    }
    if (pathname === "/api/ai/test" && method === "POST") {
      return sendJson(res, 200, await handlers.testAiConnection(await readJsonBody(req)));
    }
    if (pathname === "/api/generated/manifest" && method === "GET") {
      return sendJson(res, 200, handlers.getGeneratedManifest());
    }
    if (pathname === "/api/generated/module" && method === "GET") {
      const kind = urlObj.searchParams.get("kind") || "";
      const id = urlObj.searchParams.get("id") || "";
      const src = handlers.getGeneratedModuleSource(kind, id);
      if (!src) return sendJson(res, 404, { ok: false, error: "Generated module not found" });
      // PixelPipeline: to read, not to run: no browser takes this as a script (it is drawn in the helper process, ai/pp-sandbox/)
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "no-store" });
      res.end(src);
      return;
    }
    if (pathname === "/api/generated/entry" && method === "DELETE") {
      return sendJson(res, 200, handlers.deleteGeneratedAsset(urlObj.searchParams.get("kind") || "", urlObj.searchParams.get("id") || ""));
    }
    if (pathname === "/api/generated/revert" && method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, handlers.revertGeneratedAsset(body?.kind || "", body?.id || ""));
    }
    if (pathname === "/api/export/mp4" && method === "POST") {
      const body = await readJsonBody(req, 32 * 1024 * 1024);
      const { buf, alphaFallback } = await handlers.encodeMp4(body || {});
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": buf.length,
        "X-Vfx-Alpha-Fallback": alphaFallback ? "1" : "0",
        "Cache-Control": "no-store"
      });
      res.end(buf);
      return;
    }
    if (pathname === "/api/generate/handoff" && method === "POST") {
      const body = await readJsonBody(req);
      return sendJson(res, 200, handlers.handoffGenerateJob(body?.jobId || ""));
    }
    if (pathname === "/api/generate/split" && method === "POST") {
      return sendJson(res, 200, await handlers.splitGeneratedAsset(await readJsonBody(req)));
    }
    if (pathname === "/api/cards" && method === "GET") {
      return sendJson(res, 200, handlers.listCards());
    }
    if (pathname === "/api/cards" && method === "POST") {
      return sendJson(res, 200, handlers.saveCard(await readJsonBody(req)));
    }
    if (pathname === "/api/cards" && method === "DELETE") {
      return sendJson(res, 200, handlers.deleteCard(urlObj.searchParams.get("id") || ""));
    }
    if (pathname === "/api/cards/detail" && method === "GET") {
      return sendJson(res, 200, handlers.getCard(urlObj.searchParams.get("id") || ""));
    }
    if (pathname === "/api/cards/export" && method === "GET") {
      return sendJson(res, 200, handlers.exportCardBundle(urlObj.searchParams.get("id") || ""));
    }
    if (pathname === "/api/cards/import" && method === "POST") {
      return sendJson(res, 200, handlers.importCardFromPackage(await readJsonBody(req)));
    }
    if (pathname === "/api/cards/import-pixelfx" && method === "POST") {
      return sendJson(res, 200, handlers.importPixelfxSample(await readJsonBody(req)));
    }
    if (pathname === "/api/audio/capabilities" && method === "GET") {
      return sendJson(res, 200, handlers.getAudioCapabilities());
    }
    if (pathname === "/api/audio/fit" && method === "POST") {
      return sendJson(res, 200, await handlers.fitAudioSample(await readJsonBody(req, 16 * 1024 * 1024)));
    }
    if (pathname === "/api/audio/check" && method === "POST") {
      return sendJson(res, 200, handlers.checkAudioQuality(await readJsonBody(req, 16 * 1024 * 1024)));
    }
    if (pathname === "/api/generate" && method === "POST") {
      const body = await readJsonBody(req);
      const wantsNdjson = String(req.headers.accept || "").includes("application/x-ndjson");
      const reqAbort = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) reqAbort.abort();
      });

      const events = [];
      let headersWritten = false;
      const ensureHead = () => {
        if (headersWritten) return;
        headersWritten = true;
        res.writeHead(200, {
          "Content-Type": wantsNdjson ? "application/x-ndjson; charset=utf-8" : "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Accel-Buffering": "no"
        });
        if (!wantsNdjson) res.write(" ");
      };

      const job = handlers.createGenerateJob(body, {
        signal: reqAbort.signal,
        onEvent(ev) {
          ensureHead();
          if (res.writableEnded || res.destroyed) return;
          if (wantsNdjson) {
            res.write(`${JSON.stringify(ev)}\n`);
          } else if (ev.type === "result") {
            events.push(ev.data);
          }
        }
      });

      ensureHead();
      const hb = setInterval(() => {
        if (res.writableEnded || res.destroyed) return;
        if (wantsNdjson) res.write(`${JSON.stringify({ type: "ping" })}\n`);
        else res.write(" ");
      }, 10000);

      try {
        const finalRes = await job.promise;
        clearInterval(hb);
        if (!res.writableEnded && !res.destroyed) {
          if (wantsNdjson) res.end();
          else res.end(JSON.stringify(events[0] ?? finalRes));
        }
      } catch (genErr) {
        clearInterval(hb);
        if (!res.writableEnded && !res.destroyed) {
          const errObj = { ok: false, error: genErr?.message || "生成服务内部错误" };
          if (wantsNdjson) {
            res.write(`${JSON.stringify({ type: "result", data: errObj })}\n`);
            res.end();
          } else {
            res.end(JSON.stringify(errObj));
          }
        }
      }
      return;
    }

    return sendJson(res, 404, { ok: false, error: "API route not found" });
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded && !res.destroyed) {
        res.end(JSON.stringify({ ok: false, error: err.message || "Internal server error" }));
      }
      return;
    }
    return sendJson(res, err.status || 500, {
      ok: false,
      error: err.message || "Internal server error",
      ...(err.errors ? { errors: err.errors } : {})
    });
  }
}

/**
 * PixelPipeline: the page runs the scripts of app/ (that is ui-dist/), sdk/ and pp-shared/ and no others: none out of a text (names that an AI gave its things are written into the page),
 * none from data: or blob:, none from projects/ or /api/, no eval. It talks to this server and to the pixel workbench on this computer.
 */
const ppPolicy = host => { const me = `http://${host}`, code = ["app", "sdk", "pp-shared"].map(d => `${me}/${d}/`).join(" "); return `default-src 'self'; script-src ${code}; worker-src ${code}; connect-src 'self' http://127.0.0.1:* http://localhost:*; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'`; };

/** PixelPipeline: by the name that is on the disk (Windows also knows .ai-config.json as AI-CON~1.JSO) */
const ppHidden = full => path.relative(fs.realpathSync.native(DIR), fs.realpathSync.native(full)).split(/[\\/]/).some(part => part.startsWith(".") && part !== "..");

export function createStudioServer() {
  const handlers = createStudioHostHandlers({
    studioDir: DIR,
    projectsDir: PROJECTS_DIR,
    templatesDir: TEMPLATES_DIR
  });
  handlers.ensureProjectsDir();

  const server = http.createServer((req, res) => {
    // PixelPipeline: only this page and programs on this computer, for every address; what can't be read isn't answered (it used to end the server)
    let urlObj, reqPath;
    try { urlObj = new URL(req.url || "/", "http://127.0.0.1"); reqPath = decodeURIComponent(urlObj.pathname); } catch { res.writeHead(400); res.end(); return; }
    if (!letIn(req, res, reqPath)) return;

    // PixelPipeline: started when, is there newer code, start again
    if (ppLife) {
      if (!ppLife.enter(req, res, reqPath)) return;
      if (reqPath === "/api/pp/info") return sendJson(res, 200, { ok: true, app: "pixelpipeline", life: ppLife.info() });
      if (reqPath === "/api/pp/restart") return ppLife.restart(req, res);
      if (reqPath === "/api/pp/page-settings") return void import("../../pixel/lib/page-settings.mjs").then(m => m.handlePageSettings(req, res, path.join(PROJECTS_DIR, ".page-settings.json"), urlObj.searchParams.has("take"))).catch(err => sendJson(res, 500, { ok: false, error: err.message }));
      const shared = /^\/pp-shared\/(life\.js|fx-play\.js|first\.js|take\.html|icon-vfx\.png)$/.exec(reqPath), sharedFile = shared && path.resolve(DIR, "../../pixel/shared", shared[1]);
      if (shared && fs.existsSync(sharedFile)) { res.writeHead(200, { "Content-Type": MIME[path.extname(sharedFile)] || "application/octet-stream", "Cache-Control": "no-store" }); return void fs.createReadStream(sharedFile).pipe(res); }
    }
    if (reqPath.startsWith("/api/")) {
      handleApi(handlers, req, res, urlObj);
      return;
    }

    if (reqPath === "/" || reqPath === "/app") {
      res.writeHead(302, { Location: "/app/" });
      res.end();
      return;
    }

    let rel = reqPath.replace(/^\/+/, "");
    if (rel.endsWith("/")) rel += "index.html";

    // Serve built V2 UI in `ui-dist/` at `/app/...`
    let full = null;
    const hasBuiltUi = fs.existsSync(path.join(UI_DIST_DIR, "index.html"));
    if (rel === "app" || rel.startsWith("app/")) {
      if (hasBuiltUi) {
        const uiRel = rel.replace(/^app\/?/, "") || "index.html";
        const uiCand = path.resolve(UI_DIST_DIR, uiRel);
        if (isSubPath(UI_DIST_DIR, uiCand) && fs.existsSync(uiCand) && !fs.statSync(uiCand).isDirectory()) {
          full = uiCand;
        } else if (!uiRel.includes(".")) {
          full = path.join(UI_DIST_DIR, "index.html");
        }
      } else {
        // PixelPipeline: the built page is part of the program, nobody who uses it has to build anything
        res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end("<!doctype html><meta charset=\"utf-8\"><title>特效工作台</title><body style=\"background:#121316;color:#e4e4e7;font-family:system-ui,sans-serif;padding:40px;line-height:1.7\"><h2>特效工作台的页面文件不见了</h2><p>缺的是 vfx/vfx-studio/ui-dist 文件夹。重新更新一次 PixelPipeline 就会回来。</p></body>");
        return;
      }
    }

    if (!full) {
      const std = path.resolve(DIR, rel);
      if (isSubPath(DIR, std) && fs.existsSync(std) && !fs.statSync(std).isDirectory()) {
        full = std;
      }
    }

    // PixelPipeline: nothing hidden (projects/.ai-config.json has the key in it, projects/.generated and projects/.cards code from elsewhere)
    if (!full || ppHidden(full)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream",
      "Content-Security-Policy": ppPolicy(req.headers.host), // PixelPipeline
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(full).pipe(res);
  });

  server.requestTimeout = 0;
  server.headersTimeout = 65000;
  server.keepAliveTimeout = 65000;
  return server;
}

export function buildPortCandidates(preferredPort = PORT) {
  const p = Number(preferredPort) || 4180;
  const raw = [p, p + 1, p + 2, 14180, 14181, 14182, 18080, 18081, 24180, 0];
  const seen = new Set();
  const out = [];
  for (const cand of raw) {
    if (cand !== 0 && (cand < 1024 || cand > 65535)) continue;
    if (seen.has(cand)) continue;
    seen.add(cand);
    out.push(cand);
  }
  return out;
}

export function listenWithFallback(server, preferredPort = PORT, host = "127.0.0.1") {
  const candidates = buildPortCandidates(preferredPort);
  return new Promise((resolve, reject) => {
    let idx = 0;
    let firstErr = null;

    const tryNext = () => {
      const port = candidates[idx];
      const onError = err => {
        server.off("listening", onListening);
        if (!firstErr) firstErr = { port, code: err?.code || "ERR", message: err?.message || String(err) };
        const retryable = err?.code === "EACCES" || err?.code === "EADDRINUSE";
        if (retryable && idx + 1 < candidates.length) {
          idx += 1;
          tryNext();
          return;
        }
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        const addr = server.address();
        const actualPort = typeof addr === "object" && addr ? addr.port : port;
        resolve({ port: actualPort, preferredPort, fallbackFrom: firstErr });
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, host);
    };

    tryNext();
  });
}

const isMain = Boolean(process.argv[1]) && pathsEqual(path.resolve(process.argv[1]), fileURLToPath(import.meta.url));
if (isMain) {
  const server = createStudioServer();
  listenWithFallback(server, PORT, "127.0.0.1").then(({ port: actualPort, preferredPort, fallbackFrom }) => {
    if (fallbackFrom && actualPort !== preferredPort) {
      const reason = fallbackFrom.code === "EACCES"
        ? "被系统保留 (EACCES，常见于 Windows WSL2/Hyper-V/Docker 排除端口段)"
        : `已被占用 (${fallbackFrom.code})`;
      console.warn(`[VFX Studio] 端口 ${preferredPort} ${reason}，已自动切换至可用端口 ${actualPort}`);
    }
    console.log(`VFX Studio running at http://127.0.0.1:${actualPort}/app/`);
    if (!fs.existsSync(path.join(UI_DIST_DIR, "index.html"))) {
      console.warn("[VFX Studio] 缺少 vfx-studio/ui-dist，页面打不开");
    }
  }).catch(err => {
    console.error(`[VFX Studio] 启动失败 (${err?.code || "ERR"}): ${err?.message || err}`);
    console.error("可尝试手动指定高位端口，例如 PowerShell: $env:PORT=14180; npm start");
    process.exit(1);
  });
}
