/**
 * Dual-Channel Text-to-VFX Generator (OpenAI-compatible HTTP API + Local CLI fallback).
 * - Dynamically loads matching Sub-Skill SKILL.md + strict code/JSON skeleton template
 * - Runs static security scanner + isolated Node Worker 3-frame render verification
 * - Auto-retries up to 2 times with error feedback on compilation/sandbox failures
 * - Persists verified assets to vfx-studio/projects/.generated/ for 0-reload ESM hot-loading
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { indexModuleSections, formatOutline, extractFocusedContext, parseAndApplyPatches } from "./code-indexer.mjs";
import { normalizeOpenAiApi, normalizeResponsesUrl, responsesHint, chatPayloadToResponses, adaptResponsesParams, responsesToChatShape } from "./pp-responses.mjs"; // PixelPipeline: 接口类型 Responses
import { asked } from "./pp-asked.mjs"; // PixelPipeline: counts the requests
import { checkModule, whyNot } from "./pp-sandbox/client.mjs"; // PixelPipeline: AI-written code runs in a process of its own
import { otherImports } from "./pp-sandbox/rules.mjs"; // PixelPipeline
import { defaultCardStore } from "./card-store.mjs";
import { buildContractPlannerSystemPrefix, compileGenerationContext, resolveFidelityProfile } from "./context-engine.mjs";
import {
  buildCompositeContractPromptSchema,
  buildSinglePartContract,
  parseOrBuildBlueprint,
  splitBodySourceIntoParts
} from "./part-splitter.mjs";

const IS_WIN = process.platform === "win32";
const AI_DIR = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_DIR = path.resolve(AI_DIR, "..");
const PROJECTS_DIR = path.join(STUDIO_DIR, "projects");
const GENERATED_DIR = path.join(PROJECTS_DIR, ".generated");
const HISTORY_DIR = path.join(GENERATED_DIR, ".history");
const MANIFEST_PATH = path.join(GENERATED_DIR, "manifest.json");
const CONFIG_PATH = process.env.VFX_AI_CONFIG || path.join(PROJECTS_DIR, ".ai-config.json"); // PixelPipeline: VFX_AI_CONFIG lets tests use a throwaway file
const SUBSKILLS_DIR = path.resolve(STUDIO_DIR, "../.agents/skills/craft-pixel-vfx-composable/subskills");

/**
 * PixelPipeline: a module is saved under the name that it gives itself, and that comes from the AI: "../../../app/main" would have been written over the page's own script.
 * A plain name, and for a new one not the name of something he already has. → what is wrong with it, for the AI
 */
export const PLAIN_NAME = /^[a-z0-9_-]{1,80}$/i;
export function nameProblem(kind, id, wanted, isEdit) {
  if (id === wanted) return null;
  if (typeof id !== "string" || !PLAIN_NAME.test(id) || isEdit || fs.existsSync(path.join(GENERATED_DIR, kind, `${id}.js`))) return `The asset's id must be exactly "${wanted}"`;
  return null;
}

const FORBIDDEN_PATTERNS = [
  [/\beval\s*\(/, "eval() is forbidden"],
  [/\bnew\s+Function\b/, "new Function is forbidden"],
  [/\bFunction\s*\(/, "Function() is forbidden"],
  [/\bfetch\s*\(/, "fetch() is forbidden"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest is forbidden"],
  [/\bWebSocket\b/, "WebSocket is forbidden"],
  [/\bimport\s*\(/, "dynamic import() inside generated asset is forbidden"],
  [/\b(window|document|globalThis|process|require)\b/, "host/DOM globals are forbidden"],
  [/\bchild_process\b|\bnode:fs\b/, "Node built-in modules are forbidden"],
  [/\bMath\.random\b/, "Math.random() is forbidden; use deterministic mulberry32 or hash2"]
];

function replaceFileSync(tmp, dest) {
  try {
    fs.renameSync(tmp, dest);
  } catch (err) {
    if (IS_WIN && (err?.code === "EPERM" || err?.code === "EACCES" || err?.code === "EEXIST")) {
      fs.copyFileSync(tmp, dest);
      try { fs.unlinkSync(tmp); } catch {}
    } else {
      throw err;
    }
  }
}

export function findLocalCliPath(cmd) {
  const locator = IS_WIN ? "where" : "which";
  try {
    const raw = execFileSync(locator, [cmd], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
    const candidates = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!candidates.length) return "";
    if (!IS_WIN) return candidates[0];
    for (const ext of [".exe", ".cmd", ".bat", ".com"]) {
      const hit = candidates.find(p => p.toLowerCase().endsWith(ext));
      if (hit) return hit;
    }
    return candidates[0];
  } catch {
    return "";
  }
}

export function detectLocalClis() {
  const found = [];
  for (const cmd of ["claude", "codex", "gemini"]) {
    const p = findLocalCliPath(cmd);
    if (p) found.push({ id: cmd, path: p });
  }
  return found;
}

export function parseCodexHttpProvider(value) {
  const id = String(value ?? "").trim();
  if (id && !/^[a-z0-9_-]+$/i.test(id)) {
    const err = new Error("Codex provider ID 只能包含英文字母、数字、下划线和连字符");
    err.status = 400;
    err.nonRetryable = true;
    throw err;
  }
  return id;
}

export function readAiConfig() {
  const clis = detectLocalClis();
  let saved = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try { saved = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); } catch {}
  }
  const defaultProvider = saved.provider
    || (saved.apiKey ? "openai" : (saved.anthropicApiKey ? "anthropic" : (clis[0] ? "cli" : "openai")));
  return {
    provider: defaultProvider,
    baseUrl: saved.baseUrl || "https://api.openai.com/v1",
    apiKey: saved.apiKey || "",
    model: saved.model || "gpt-4o-mini",
    openaiApi: normalizeOpenAiApi(saved.openaiApi), // PixelPipeline: "chat" | "responses"
    anthropicBaseUrl: saved.anthropicBaseUrl || "https://api.anthropic.com",
    anthropicApiKey: saved.anthropicApiKey || "",
    anthropicModel: saved.anthropicModel || "claude-sonnet-4-20250514",
    anthropicVersion: saved.anthropicVersion || "2023-06-01",
    cliTool: saved.cliTool || (clis[0]?.id || "claude"),
    cliModel: saved.cliModel || "sonnet",
    codexHttpProvider: saved.codexHttpProvider || "",
    detectedClis: clis
  };
}

export function saveAiConfig(patch) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  const prev = readAiConfig();
  const nextProvider = ["cli", "openai", "anthropic"].includes(patch.provider) ? patch.provider : prev.provider;
  const nextCliTool = patch.cliTool || prev.cliTool;
  let codexHttpProvider = prev.codexHttpProvider;
  if (nextProvider === "cli" && nextCliTool === "codex") {
    codexHttpProvider = parseCodexHttpProvider(patch.codexHttpProvider ?? prev.codexHttpProvider);
  } else if (patch.codexHttpProvider !== undefined) {
    try {
      codexHttpProvider = parseCodexHttpProvider(patch.codexHttpProvider);
    } catch {
      // Do not block saving Claude / OpenAI / Anthropic configs because of a stale hidden Codex field
      codexHttpProvider = prev.codexHttpProvider;
    }
  }
  const next = {
    provider: nextProvider,
    baseUrl: String(patch.baseUrl ?? prev.baseUrl).trim(),
    apiKey: patch.apiKey !== undefined ? String(patch.apiKey).trim() : prev.apiKey,
    model: String(patch.model ?? prev.model).trim(),
    openaiApi: ["chat", "responses"].includes(patch.openaiApi) ? patch.openaiApi : prev.openaiApi, // PixelPipeline
    anthropicBaseUrl: String(patch.anthropicBaseUrl ?? prev.anthropicBaseUrl).trim(),
    anthropicApiKey: patch.anthropicApiKey !== undefined ? String(patch.anthropicApiKey).trim() : prev.anthropicApiKey,
    anthropicModel: String(patch.anthropicModel ?? prev.anthropicModel).trim(),
    anthropicVersion: String(patch.anthropicVersion ?? prev.anthropicVersion).trim() || "2023-06-01",
    cliTool: nextCliTool,
    cliModel: patch.cliModel || prev.cliModel || "sonnet",
    codexHttpProvider
  };
  const tmp = `${CONFIG_PATH}.tmp.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  replaceFileSync(tmp, CONFIG_PATH);
  return readAiConfig();
}

function backupPathFor(kind, id) {
  return path.join(HISTORY_DIR, kind, `${id}.prev.js`);
}

export function hasBackupSnapshot(kind, id) {
  if (!/^[a-z0-9_-]+$/i.test(kind) || !/^[a-z0-9_-]+$/i.test(id)) return false;
  return fs.existsSync(backupPathFor(kind, id));
}

export function saveBackupSnapshot(kind, id, source) { // PixelPipeline: export
  const dir = path.join(HISTORY_DIR, kind);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(backupPathFor(kind, id), source, "utf8");
}

export function revertGeneratedAsset(kind, id) {
  if (!/^[a-z0-9_-]+$/i.test(kind) || !/^[a-z0-9_-]+$/i.test(id)) {
    throw new Error("Invalid asset kind or id");
  }
  const bak = backupPathFor(kind, id);
  if (!fs.existsSync(bak)) throw new Error("没有可撤销的历史版本快照");
  const curPath = path.join(GENERATED_DIR, kind, `${id}.js`);
  const prevSrc = fs.readFileSync(bak, "utf8");
  const curSrc = fs.existsSync(curPath) ? fs.readFileSync(curPath, "utf8") : "";
  fs.writeFileSync(curPath, prevSrc, "utf8");
  // Swap backup so user can even toggle back if desired
  if (curSrc) fs.writeFileSync(bak, curSrc, "utf8");
  else fs.unlinkSync(bak);

  const manifest = readGeneratedManifest();
  const existing = manifest.assets.find(a => a.kind === kind && a.id === id);
  const entry = {
    ...(existing || { kind, id, name: id, description: "" }),
    url: `/api/generated/module?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&v=${Date.now()}`,
    hasBackup: hasBackupSnapshot(kind, id),
    revertedAt: new Date().toISOString()
  };
  manifest.assets = [entry, ...manifest.assets.filter(a => !(a.kind === kind && a.id === id))];
  writeGeneratedManifest(manifest);
  return { ok: true, entry };
}

export function readGeneratedManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return { assets: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    const list = Array.isArray(parsed?.assets) ? parsed.assets : [];
    return {
      assets: list.map(a => ({ ...a, hasBackup: hasBackupSnapshot(a.kind, a.id) }))
    };
  } catch {
    return { assets: [] };
  }
}

export function writeGeneratedManifest(manifest) { // PixelPipeline: export
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const tmp = `${MANIFEST_PATH}.tmp.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), "utf8");
  replaceFileSync(tmp, MANIFEST_PATH);
}

export function deleteGeneratedAsset(kind, id) {
  if (!PLAIN_NAME.test(kind) || !PLAIN_NAME.test(id)) throw new Error("名字不对"); // PixelPipeline
  const manifest = readGeneratedManifest();
  manifest.assets = manifest.assets.filter(a => !(a.kind === kind && a.id === id));
  writeGeneratedManifest(manifest);
  const fp = path.join(GENERATED_DIR, kind, `${id}.js`);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
  return manifest;
}

export function getGeneratedModuleSource(kind, id) {
  if (!/^[a-z0-9_-]+$/i.test(kind) || !/^[a-z0-9_-]+$/i.test(id)) return null;
  const fp = path.join(GENERATED_DIR, kind, `${id}.js`);
  if (!fs.existsSync(fp)) return null;
  return fs.readFileSync(fp, "utf8");
}

export function staticSafetyCheck(code) {
  const issues = [];
  if (typeof code !== "string" || code.length < 40) {
    return { ok: false, issues: ["Generated code is empty or too short"] };
  }
  if (code.length > 32000) {
    return { ok: false, issues: ["Generated code exceeds 32KB safety limit"] };
  }
  for (const [rx, msg] of FORBIDDEN_PATTERNS) {
    if (rx.test(code)) issues.push(msg);
  }
  // PixelPipeline: not a search for wrong imports any more: every import must be one of the allowed lines, whatever it looks like. (This is for the AI to read;
  // what a module can really reach is decided in ai/pp-sandbox/)
  for (const line of otherImports(code)) {
    issues.push(`Disallowed import "${line}". Only lines like: import { clamp } from "/sdk/core/math.js"; with /sdk/core/{math,bezier,timeline,ribbon,index-surface,pixelfx-kit}.js are permitted.`);
  }
  if (!/\bexport\s+default\b/.test(code)) {
    issues.push("Code must contain `export default { ... }`");
  }
  return { ok: issues.length === 0, issues };
}

/**
 * Classify whether a Stage 1 error is a fatal channel/auth/offline error that MUST fail fast
 * instead of silently falling through to Stage 2 where all concurrent part calls will stall again.
 */
export function isFatalChannelError(err) {
  if (!err) return false;
  if (err.nonRetryable) return true;
  if (err.code === "STREAM_IDLE_TIMEOUT") return false;
  const msg = String(err.message || err || "");
  if (/响应超时|空闲超时|调用超时/.test(msg)) return false;
  return (
    /鉴权失败|余额不足|不存在|参数被拒绝|未配置.*API Key|HTTP\s*(?:401|402|403|404)/i.test(msg) ||
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|fetch failed|网络\/流式连接中断|启动\s+\w+\s+失败|退出码\s+\d+|确认服务具备网络权限/i.test(msg)
  );
}

function makeCancelledError() {
  const err = new Error("已取消生成");
  err.code = "CANCELLED";
  err.nonRetryable = true;
  return err;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw makeCancelledError();
}

function sleepAbortable(ms, signal) {
  if (signal?.aborted) return Promise.reject(makeCancelledError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(makeCancelledError());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

function linkAbortController(parentSignal, timeoutMs) {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort();
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    controller,
    cleanup() {
      clearTimeout(timer);
      parentSignal?.removeEventListener?.("abort", onParentAbort);
    }
  };
}

// PixelPipeline: the module is tried in the helper process (ai/pp-sandbox/), never in this one. (A bigger stage has more pixels: a little more time)
export const runSandboxTest = (code, kind, timeoutMs = 2500, customAudio = false, signal = null, contractCheck = null) =>
  checkModule(code, kind, { customAudio, contractCheck, ms: Math.round(timeoutMs * Math.min(4, Math.max(1, Math.sqrt(((contractCheck?.stageWidth || 128) * (contractCheck?.stageHeight || 128)) / 16384)))), signal });

function readSubskill(name) {
  const p = path.join(SUBSKILLS_DIR, name, "SKILL.md");
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
}

export function normalizeImportsToSdkWeb(code) { // PixelPipeline: export
  return code.replace(
    /(from\s+["'])(?:\.\.\/\.\.\/sdk\/core\/|\.\.\/\.\.\/core\/|\/sdk\/core\/)([a-zA-Z0-9_-]+\.js)(["'])/g,
    "$1/sdk/core/$2$3"
  );
}

function extractCodeBlock(text) {
  const s = String(text || "").trim();
  const blocks = [...s.matchAll(/```(?:js|javascript|mjs|json)?\s*\r?\n([\s\S]*?)```/gi)];
  if (blocks.length) {
    // Pick the longest fenced block (avoids matching tiny inline snippets)
    blocks.sort((a, b) => b[1].length - a[1].length);
    return blocks[0][1].trim();
  }
  // Handle unclosed opening fence (e.g., model hit length or omitted closing ```)
  const openOnly = s.match(/^```(?:js|javascript|mjs|json)?\s*\r?\n([\s\S]*)$/i);
  return (openOnly ? openOnly[1] : s).trim();
}

function formatSketchBlueprint(sketchContext) {
  if (!sketchContext || !Array.isArray(sketchContext.curves) || !sketchContext.curves.length) return "";
  const fps = sketchContext.fps || 24;
  const frameCount = sketchContext.frameCount || 24;
  const dur = Number((frameCount / Math.max(1, fps)).toFixed(3));
  const lines = [
    `MULTI-CURVE & REGION CHOREOGRAPHY BLUEPRINT (MUST FOLLOW STRICTLY):`,
    `- Subject Name: ${sketchContext.name || "自定义特效主体"}`,
    `- Timeline: ${frameCount} frames @ ${fps} fps -> set \`durationSec: ${dur}\` in export default`,
    ...(sketchContext.globalPrompt ? [`- Overall Direction / Style: ${sketchContext.globalPrompt}`] : []),
    `- Elements (128x128 stage coordinates, origin top-left):`
  ];
  for (const c of sketchContext.curves) {
    if (c.mode === "ellipse" || c.kind === "region") {
      const shapeTag = c.isCircle ? "circle region/contour" : "ellipse region/contour";
      lines.push(
        `  * Region #${c.index} [${shapeTag}, center=(${c.cx}, ${c.cy}), rx=${c.rx}, ry=${c.ry}, rotation=${c.rotationDeg ?? 0}deg, active t=${c.tStart}s..${c.tEnd}s (frames ${c.frameStart}-${c.frameEnd}), peak=${c.tPeak}s (frame ${c.peakFrame})]:`,
        `    intent: "${c.note || "在此椭圆/圆形区域内的主体范围或轮廓效果"}"`
      );
    } else {
      const ptsStr = JSON.stringify(c.points || []);
      const dirStr = Array.isArray(c.dir) ? `(${c.dir[0]}, ${c.dir[1]}), angle=${c.angleDeg ?? 0}deg` : "";
      lines.push(
        `  * Trajectory #${c.index} [${c.mode === "bezier" ? "cubic-bezier 4pts" : "smooth-spline"}, active t=${c.tStart}s..${c.tEnd}s (frames ${c.frameStart}-${c.frameEnd}), peak=${c.tPeak}s (frame ${c.peakFrame}), len=${c.lengthPx ?? 0}px, dir=${dirStr}]:`,
        `    points: ${ptsStr}`,
        `    intent: "${c.note || "沿此轨迹的主体视觉流"}"`
      );
    }
  }
  lines.push(
    `IMPLEMENTATION RULES FOR BLUEPRINT:`,
    `1. For Trajectories: import \`ArcCurve\` from "/sdk/core/bezier.js" for 4-point cubic-bezier curves (e.g. \`const c1 = new ArcCurve(pts); const p = c1.at(s); // {x, y, tx, ty}\`) or write a small smooth polyline sampler for smooth-spline curves.`,
    `2. For Regions (ellipse/circle contours): place the magic circle, shockwave ring, barrier dome, explosion zone, or ground impact EXACTLY at \`(cx, cy)\` with radii \`(rx, ry)\` and rotation \`rot = rotationDeg * Math.PI / 180\`. When rotation is 0 you can use \`surf.ring(cx, cy, rx, ry, ...)\` directly; when rotated, transform local points \`(rx*cos(a), ry*sin(a))\` by \`(cos(rot), sin(rot))\`.`,
    `3. Strictly obey each element's time window [tStart, tEnd] and peak time tPeak, and render the exact visual concept described in its \`intent\`.`,
    `4. Label each element's rendering block with \`// @section draw:elem1 | #1 ...\` so future surgical edits can target individual curves/regions cleanly.`,
    `5. Keep white-box lv 1..6 shading, volumetric surf.poly()/surf.quadRibbon()/surf.ring()/surf.glint(), and call surf.addDarkRim(2) at the very end of draw().`
  );
  return lines.join("\n");
}

export function buildPromptForTarget( // PixelPipeline: export (pp-assets.mjs)
  targetKind,
  userPrompt,
  uniqueId,
  { mode = "fast", existingCode = "", customAudio = false, sketchContext = null, suppressGenericRef = false, stageSize = null } = {}
) {
  const stageW = Math.max(32, Math.min(512, Math.round(Number(stageSize?.width) || 128)));
  const stageH = Math.max(32, Math.min(512, Math.round(Number(stageSize?.height) || 128)));
  const isCustomStage = stageW !== 128 || stageH !== 128;
  if (targetKind === "palette") {
    return {
      isJson: true,
      system: `You are a pixel-art VFX colorist. Return ONLY a valid JSON object (no prose) for a luminance-monotonic 7-step pixel VFX palette.
Format:
{
  "name": "简短中文名(2-5字)",
  "description": "一句话描述",
  "colors": ["#hex0", "#hex1", "#hex2", "#hex3", "#hex4", "#hex5", "#hex6"]
}
Rules:
- colors[0] is darkest halo/shadow (luminance 5-15%), colors[1] is 1px crisp dark rim, ..., colors[5] highlight, colors[6] near-white hot core.
- Luminance must strictly increase from index 0 to index 6.`,
      user: `请为以下特效描述设计 7 阶像素色板：${userPrompt}`
    };
  }

  if (targetKind === "projectile_cfg") {
    return {
      isJson: true,
      system: `You are a pixel VFX designer. Return ONLY a valid JSON object configuring a projectile node:
{
  "name": "简短中文名",
  "shape": "orb | arrow | bolt | shard",
  "path": "arc | linear | wave | curve",
  "easing": "linear | accel | easeOut | easeInOut",
  "arcHeight": 16,
  "waveAmp": 10,
  "waveCycles": 2,
  "frameStart": 1,
  "frameEnd": 15,
  "headRadius": 6,
  "trailLen": 0.45
}`,
      user: `请根据描述配置投射物参数：${userPrompt}`
    };
  }

  if (targetKind === "emitter_cfg") {
    return {
      isJson: true,
      system: `You are a pixel VFX designer. Return ONLY a valid JSON object configuring a seamless-loop status emitter node:
{
  "name": "简短中文名",
  "pattern": "shield | orbit | rise | frost | heal",
  "count": 14,
  "radius": 26,
  "squash": 0.45,
  "cycles": 1,
  "size": 2.4
}`,
      user: `请根据描述配置循环状态发射器参数：${userPrompt}`
    };
  }

  const INDEX_SURFACE_API = `IndexSurface API (${stageW}x${stageH} white-box grid, lv 0=empty, 1=dark rim/core, 2..4=body volume, 5=bright, 6=hot white core):
- surf.w (${stageW}), surf.h (${stageH})${isCustomStage ? ` — CUSTOM NON-128 CANVAS! Use full 0..${stageW} x 0..${stageH} coordinates and export \`stageWidth: ${stageW}, stageHeight: ${stageH}\` on default object!` : ""}
- surf.put(x, y, lv, fx=0, fy=0): max-blend pixel write (only overwrites if lv is higher)
- surf.putBehind(x, y, lv): write only into empty pixels (behind existing foreground)
- surf.disk(cx, cy, r, lv, fx=0, fy=0): filled pixel disk
- surf.poly(pts, lvOrFn, fx=0, fy=0): scanline polygon fill! pts=[[x,y],...]; lvOrFn is constant 1..6 or (x,y)=>lv. PREFER THIS for sharp jaws, blades, crystals, runes, armor/skull silhouettes!
- surf.quadRibbon(p0, p1, p2, wStart, wMid, wEnd, lvEdge=2, lvMid=4, lvCore=6, fx=0, fy=0): auto-dense continuous tapered Bezier ribbon (zero comb gaps)! PREFER THIS for curved horns, crescent slashes, lightning arcs, vortex tails, flame tendrils!
- surf.ring(cx, cy, rx, ry, width=3, lvCore=6, lvMid=4, lvEdge=2, wobbleFn=null): auto-dense elliptical shockwave ring (zero comb gaps)! wobbleFn=(angle,cosA,sinA)=>offsetPx.
- surf.glint(cx, cy, ax, ay): crisp 4-point star impact flash!
- surf.line(x0, y0, x1, y1, lv): 1px line (use for thin wind streaks/sparks ONLY, NEVER main shapes)
- surf.addLight(x, y, r, amount): local Bayer pixel glow (4 args, amount ~0.2..0.8)
- surf.addDarkRim(minNeighborLv=2): adds crisp 1px lv=1 outline around all drawn pixels — MUST be called AT THE VERY END of draw() after all shapes are drawn!
- surf.level (Uint8Array), surf.edgeDist (Uint8Array, 0=inside, 1..10=distance outside), surf.flowX/Y (Float32Array)
Math imports from "/sdk/core/math.js": clamp, lerp, smoothstep (supports both 1-arg smoothstep(t) and 3-arg smoothstep(a,b,x)), easeOutCubic, easeInOutCubic, fbm2, hash2, mulberry32`;

  const GOLDEN_BODY_REF = `// GOLDEN REFERENCE (AAA pixel VFX quality — multi-phase timing, volumetric tapered arcs, FBM jagged rift, dark core + hot rim, @section anchors, addDarkRim at END):
import { clamp, lerp, smoothstep, fbm2 } from "/sdk/core/math.js";
const outExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)));
export default {
  id: "ref_dim_slash", type: "body", archetype: "detached", name: "次元斩击", durationSec: 1.2, audio: { material: "steel" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    // @section draw:slash_arc | 主体斩弧（0.12-0.52s）：锥形体积剑弧与外刃高光
    if (t > 0.12 && t < 0.52) {
      const lt = t - 0.12, headU = outExpo(lt / 0.08), tailU = lt <= 0.14 ? 0 : smoothstep((lt - 0.14) / 0.26);
      for (let i = 0; i <= 56; i++) {
        const f = i / 56, u = lerp(tailU, headU, f), ang = lerp(-2.2, 0.85, u);
        const px0 = CX + Math.cos(ang) * 46, py0 = CY + Math.sin(ang) * 26;
        const nx = Math.cos(ang), ny = Math.sin(ang);
        const halfW = 9 * (1 - 0.6 * tailU) * Math.pow(Math.sin(f * Math.PI), 0.65);
        for (let j = 0; j <= Math.max(3, Math.ceil(halfW * 2)); j++) {
          const k = (j / Math.max(3, Math.ceil(halfW * 2))) * 2 - 1;
          const lv = (1 - k) * halfW <= 1.8 && f > 0.2 ? 6 : (k > 0 ? 5 : (k > -0.5 ? 4 : 2));
          surf.put(px0 + nx * k * halfW, py0 + ny * k * halfW, lv, nx, ny);
        }
      }
    }
    // @section draw:spatial_rift | 次元裂隙（0.48-1.15s）：FBM锯齿裂口、暗核与炽白裂边
    if (t >= 0.48 && t < 1.15) {
      const age = t - 0.48, openU = outExpo(age / 0.07), closeU = age < 0.28 ? 0 : smoothstep((age - 0.28) / 0.35);
      const halfLen = lerp(50, 8, closeU) * openU, maxHalfW = lerp(12, 0.6, closeU) * openU;
      for (let y = CY - 52; y <= CY + 52; y++) for (let x = CX - 52; x <= CX + 52; x++) {
        const dx = x - CX, dy = y - CY, u = dx * 0.96 - dy * 0.26, v = dx * 0.26 + dy * 0.96;
        if (Math.abs(u) > halfLen) continue;
        const uf = Math.abs(u) / Math.max(1, halfLen);
        const jag = (fbm2(u * 0.16 + 4.2, (v >= 0 ? 1.7 : 9.3) + age * 2.5, 9) - 0.48) * 5.8;
        const lw = Math.max(0, maxHalfW * Math.pow(1 - uf * uf, 0.78) + jag), av = Math.abs(v);
        if (av > lw + 2) continue;
        const lv = av < lw * 0.52 && closeU < 0.7 ? 1 : (av < lw * 0.78 ? 6 : (av < lw + 0.8 ? 4 : 2));
        surf.put(x, y, lv, 0.26 * Math.sign(v), 0.96 * Math.sign(v));
      }
      surf.addLight(CX, CY, 24 * (1 - closeU * 0.5), 0.65 * (1 - closeU));
    }
    // @section draw:telemetry | 末尾暗边收口与遥测返回
    surf.addDarkRim(3);
    const impact = t >= 0.48 && t < 0.62 ? 1 - (t - 0.48) / 0.14 : 0;
    return { impact, energy: clamp(0.6 + impact * 0.4), headX: CX, headY: CY, maxWidth: 22 };
  }
};`;

  const GOLDEN_TEXTURE_REF = `// GOLDEN REFERENCE (crisp tapered pixel blade brush with hot outer edge, FBM internal energy streaks, trailing breakup):
import { clamp, fbm2, hash2 } from "/sdk/core/math.js";
import { standardTimeline } from "/sdk/core/timeline.js";
export default {
  id: "ref_blade", type: "texture", name: "月牙剑气", darkRim: true, audio: { material: "steel" },
  timeline: (life, revealFrac) => standardTimeline(life, revealFrac, { headPow: 2.6, hold: 0.12, thinOut: 0.45 }),
  sample({ s, v, rel, cross, life, erode, seed }) {
    const n = fbm2(s * 7.5 + seed * 0.1, v * 4.5 - life * 2.2, seed);
    if (erode > 0 && n < erode * 0.85 * (1 - rel * 0.45)) return 0;
    if (v > 0.78 && rel > 0.22) return 6;
    if (v > 0.52) return n > 0.42 ? 5 : 4;
    if (v > 0.24) return n > 0.52 ? 4 : 3;
    return n > 0.48 && hash2(Math.floor(s * 36), Math.floor(v * 14), seed) > 0.35 ? 2 : 0;
  }
};`;

  const GOLDEN_TRAIT_REF = `// GOLDEN REFERENCE (reads surf.edgeDist & surf.flowX/Y, writes crisp tapered arcs/sparks via surf.put / putBehind):
import { clamp, fbm2 } from "/sdk/core/math.js";
export default {
  id: "ref_crackle", type: "trait", name: "边缘电弧", stage: "overlay",
  params: { intensity: { label: "强度", min: 0.3, max: 2.0, step: 0.1, value: 1.0 } },
  apply(surf, ctx, params) {
    const pts = surf.edgePoints || [];
    if (!pts.length) return;
    const count = Math.round(6 * (params.intensity ?? 1));
    for (let k = 0; k < count; k++) {
      const p = pts[Math.floor(ctx.rng() * pts.length)];
      let x = p[0], y = p[1], ang = ctx.rng() * Math.PI * 2;
      for (let s = 0; s < 10; s++) {
        ang += (ctx.rng() - 0.5) * 1.1;
        x += Math.cos(ang) * 1.8; y += Math.sin(ang) * 1.8;
        surf.put(x, y, s < 3 ? 6 : (s < 7 ? 5 : 3));
      }
    }
  }
};`;

  const GOLDEN_ELEMENT_REF = `// GOLDEN REFERENCE (colorless white-box level 1..6 distance-field advected FBM flowing pixel mantle using surf.edgeDist + putBehind — NO palette array):
import { fbm2 } from "/sdk/core/math.js";
export default {
  id: "ref_fire", type: "element", name: "流火", audioKit: "fire",
  motion: { rise: -1.1, jitter: 1.2, breakup: 0.38, hollowCore: false },
  decorate(surf, pts, ctx) {
    const W = surf.w, H = surf.h, t = ctx.frame * 0.24, seed = (ctx.seed || 101) * 0.17;
    for (let y = 2; y < H - 2; y++) {
      const row = y * W;
      for (let x = 2; x < W - 2; x++) {
        const d = surf.edgeDist[row + x];
        if (d < 1 || d > 9) continue;
        const warp = (fbm2(x * 0.11 + seed, y * 0.11 + t * 0.9, 5) - 0.5) * 5.0;
        const n = fbm2((x + warp) * 0.14, (y + t * 2.4) * 0.14, 7);
        const reach = 2.0 + n * 7.2;
        if (d > reach) continue;
        const r = d / reach;
        const lv = r < 0.26 ? 5 : (r < 0.55 ? 4 : (r < 0.8 ? 3 : 2));
        surf.putBehind(x, y, lv);
      }
    }
  }
};`;

  const sketchDuration = sketchContext?.frameCount
    ? Number((sketchContext.frameCount / Math.max(1, sketchContext.fps || 24)).toFixed(3))
    : 1.0;

  const skillMap = {
    body: {
      subskill: "body-design",
      reference: GOLDEN_BODY_REF,
      skeleton: `import { clamp, lerp, smoothstep, easeOutCubic, fbm2, mulberry32 } from "/sdk/core/math.js";
${sketchContext?.curves?.length ? `import { ArcCurve } from "/sdk/core/bezier.js";\n` : ""}
export default {
  id: "${uniqueId}",
  type: "body",
  name: "${(sketchContext?.name || "中文名(2-6字)").replace(/"/g, "")}",
  archetype: "detached", // "detached" | "impact"
  durationSec: ${sketchDuration},
  description: "一句话视觉特征描述",
  audio: { material: "arc" }, // steel | air | arc | flame | glass | gravity | blast
  draw(surf, t) {
    const W = surf.w, H = surf.h, cx = W * 0.5, cy = H * 0.5;
    const p = clamp(t / this.durationSec, 0, 1);
    const rng = mulberry32(101 + Math.floor(t * 24) * 37);
    // Multi-phase volumetric shapes (anticipation -> burst/strike -> FBM dissolve), then surf.addDarkRim(2) at the END!
    return { impact: 0, energy: 0.5, headX: cx, headY: cy, maxWidth: 16 };
  }
};`
    },
    texture: {
      subskill: "texture-design",
      reference: GOLDEN_TEXTURE_REF,
      skeleton: `import { clamp, fbm2, hash2 } from "/sdk/core/math.js";
import { standardTimeline } from "/sdk/core/timeline.js";

export default {
  id: "${uniqueId}",
  type: "texture",
  name: "中文名(2-6字)",
  description: "一句话笔触描述",
  darkRim: true,
  audio: { material: "steel" }, // steel | air | arc | flame | glass
  timeline: (life, revealFrac) => standardTimeline(life, revealFrac, { headPow: 2.4, hold: 0.12, thinOut: 0.48 }),
  sample({ s, v, rel, cross, life, erode, reveal, seed }) {
    // Return 0..6 white-box level
    return 0;
  }
};`
    },
    trait: {
      subskill: "trait-design",
      reference: GOLDEN_TRAIT_REF,
      skeleton: `import { clamp, fbm2 } from "/sdk/core/math.js";

export default {
  id: "${uniqueId}",
  type: "trait",
  name: "中文名(2-6字)",
  stage: "overlay", // "trail" | "surface" | "deform" | "overlay"
  description: "一句话动态修饰描述",
  params: {
    intensity: { label: "强度", min: 0.2, max: 2.0, step: 0.1, value: 1.0 }
  },
  apply(surf, ctx, params) {
    // Mutate IndexSurface using surf.level, surf.edgeDist, surf.put, surf.putBehind, surf.addLight; use ctx.rng (never Math.random)
  }
};`
    },
    element: {
      subskill: "element-design",
      reference: GOLDEN_ELEMENT_REF,
      skeleton: `import { fbm2 } from "/sdk/core/math.js";

export default {
  id: "${uniqueId}",
  type: "element",
  name: "中文名(1-3字)",
  audioKit: "fire", // fire | ice | thunder | venom | void | holy
  description: "一句话无色物理微粒描述",
  motion: { rise: -0.8, jitter: 1.4, breakup: 0.4, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    // Colorless white-box levels 1..6 ONLY (no palette/RGB): use surf.edgeDist, surf.flowX/Y, surf.putBehind / surf.put, ctx.rng (never Math.random)
  }
};`
    }
  };

  const spec = skillMap[targetKind];
  if (!spec) throw new Error(`Unsupported targetKind: ${targetKind}`);
  const subskillDoc = readSubskill(spec.subskill);

  const deepAddon = mode === "deep"
    ? `\nDEEP QUALITY MODE DIRECTIVE:
- Keep internal reasoning focused (under 900 words) so full output budget goes into rich, dramatic, complete JS code.
- Architect a boss-tier 3-phase combat animation choreography: Phase 1 dramatic anticipation/windup -> Phase 2 unmistakable commanding hero silhouette with foreground/midground/background volume & dynamic motion trail -> Phase 3 impact flash/shockwave/cracks + FBM organic erosion & crisp spark dissolve.
- Use surf.poly(), surf.quadRibbon(), surf.ring(), and surf.glint() heavily for razor-sharp, gap-free pixel silhouettes instead of crude ovals or 1px lines.
- Maximize dark-vs-bright contrast: pair lv=1..2 dark cavities/cores against lv=5..6 blazing leading edges, and ALWAYS finish with surf.addDarkRim(2).`
    : `\nHIGH-CRAFT VISUAL DIRECTIVE:
- Sculpt unmistakable, recognizable hero anatomy whenever the prompt names a concrete subject (e.g., for a sword/greatsword: tapered double-edged blade + central lv=6 fuller ridge + lv=2 bevel shadow + winged crossguard + hilt + pommel gem + sweeping motion trail + ground impact burst; for a dragon/claw/meteor/array: full sculpted silhouette, NEVER reduce concrete objects to generic circles or thin arcs).
- Write straightforward, bug-free shading callbacks (NEVER write tricky eroder wrappers that return 0 during active strike phases). Ensure peak frames fill a bold 40-70% of the ${stageW}x${stageH} stage with strong lv=1..2 vs lv=5..6 contrast.`;

  const sketchBlueprint = formatSketchBlueprint(sketchContext);
  const sketchAudioHint = (customAudio && sketchContext?.curves?.length)
    ? `\n  5. CURVE TIMING SYNC: Align major audio transients/whooshes/impacts to the curve peak times: ${sketchContext.curves.map(c => `Curve #${c.index} @ t=${c.tPeak}s (${c.note || "burst"})`).join("; ")}.`
    : "";

  const audioAddon = customAudio
    ? `\n---\nAUDIO DESIGN SUB-SKILL (REQUIRED because customAudio is ON):\n${readSubskill("audio-design")}\n---
CUSTOM DSP CONTRACT — You MUST add an \`audioFx(L, R, ctx)\` method to the exported default object:
- Signature: \`audioFx(L, R, ctx)\` where \`L\` and \`R\` are Float32Array(Math.floor(ctx.sr * ctx.durationSec)) stereo buffers (add into them via \`L[i] += ...; R[i] += ...\`).
- \`ctx\` provides: \`{ sr: 44100, durationSec, impacts: [{ t, strength, pan }], peakSec, env, seed, rng, params }\`.
- Follow the Audio Design Sub-Skill strictly:
  1. NO raw harsh white-noise hiss (use 1-pole smoothed brown/pink noise or resonant modal sine clusters).
  2. Align main bursts/transients to \`ctx.impacts\` (or \`ctx.peakSec\`), NEVER hardcode fixed unrelated timestamps.
  3. 100% deterministic using \`ctx.rng()\` (NEVER Math.random()).
  4. Keep peak amplitude clean (~0.3..0.85), zero NaN/Infinity, smooth fade-in/fade-out envelopes (no clicks).${sketchAudioHint}`
    : "";

  const isEdit = Boolean(existingCode);
  const userMsg = isEdit
    ? `以下是当前已生成的像素特效完整代码（id="${uniqueId}"），请保留其优秀部分并根据用户的修改意见进行高质量改写升级：\n\`\`\`js\n${existingCode}\n\`\`\`\n\n${sketchBlueprint ? `${sketchBlueprint}\n\n` : ""}用户修改意见：${userPrompt}`
    : sketchBlueprint
      ? `请严格按照以下多曲线分镜蓝图与每条曲线的意图备注，设计并实现高质感像素特效主体（id="${uniqueId}"）：\n\n${sketchBlueprint}\n\n补充说明：${userPrompt}`
      : `请设计并实现以下高质感像素特效资产：${userPrompt}`;

  const refBlock = !suppressGenericRef && spec.reference ? `\n---\n${spec.reference}\n---` : "";
  return {
    isJson: false,
    system: `You are an elite pixel-art game VFX engineer (Dead Cells / Hyper Light Drifter / Blasphemous caliber) writing a single zero-dependency ES Module plugin for VFX Studio.
Follow the Sub-Skill specification below strictly:
---
${subskillDoc}
---
${INDEX_SURFACE_API}${refBlock}${deepAddon}${audioAddon}
STRICT RULES:
1. Output ONLY raw JavaScript code inside a single \`\`\`js ... \`\`\` block. No explanation text.
2. Only import from "/sdk/core/math.js", "/sdk/core/bezier.js", "/sdk/core/timeline.js", or "/sdk/core/pixelfx-kit.js".
3. NEVER use Math.random(), eval(), Function(), fetch(), window, document, or process. Use ctx.rng or mulberry32().
4. Write ONLY white-box semantic levels 1..6 (never hardcode RGB colors).
5. VISUAL QUALITY BAR: NEVER draw flat 1px stick lines or crude ovals! Use surf.poly(), surf.quadRibbon(), surf.ring(), and surf.glint() for dense, gap-free silhouettes, multi-phase timing, FBM organic breakup, and ALWAYS call surf.addDarkRim(2) AT THE VERY END of draw().
6. SELF-INDEXING SECTION ANCHORS (REQUIRED for fast surgical AI edits): Place a concise 1-line anchor comment above every top-level helper function AND every logical visual/audio phase inside draw()/sample()/apply()/decorate()/audioFx():
   \`// @section <id> | <8-20字简略中文描述，说明画什么/什么声音与时间段>\`
   Examples: \`// @section helper:drawArray | 底部旋转法阵（椭圆外环与符文）\`, \`// @section draw:charge | 蓄势阶段（0-0.18s）：暗核坍缩\`, \`// @section audio:impact | 落地重击（钢刃瞬态+胸腔低频）\`. Keep each anchor to ONE short line (no verbose multi-line comments).
7. CLEAN STRUCTURE: Use clear helper functions and loops rather than repeating boilerplate coordinates (keep total module cleanly under 24KB) so the full effect is visually rich and always finishes inside a single closed \`\`\`js ... \`\`\` block.
8. Keep id strictly equal to "${uniqueId}".
9. Follow this exact export skeleton:
\`\`\`js
${spec.skeleton}
\`\`\``,
    user: userMsg
  };
}

export function isReasoningModelName(modelName) {
  return /(?:reasoner|deepseek-flash|deepseek-v3\.2|\br1\b|\bo[134](?:[-_.]|$)|\bgpt-5(?:[-_.]|$)|thinking|qwq|qwen3|glm-z1|glm-4\.[5-9]|gemini-2\.5|gemini-3|claude-(?:3[-.]7|sonnet-4|opus-4)|minimax-m\d|kimi-k2|doubao-seed)/i.test(
    String(modelName || "")
  );
}

function appendThinkingCap(prev, chunk, maxChars = 12000) {
  if (!chunk) return prev;
  const merged = prev + chunk;
  return merged.length > maxChars ? merged.slice(-maxChars) : merged;
}

export function buildThinkingHandoffMessage(thinkingText) {
  const clean = String(thinkingText || "").trim();
  if (!clean) {
    return "Skip extended thinking completely and immediately output ONLY the exact runnable response requested in the system prompt (a single closed ```js ... ``` or ```json ... ``` code block, or <<<SEARCH ... === ... >>> patch blocks when editing).";
  }
  const excerpt = clean.length > 4800
    ? `${clean.slice(0, 1600)}\n...\n${clean.slice(-3200)}`
    : clean;
  return [
    "You have ALREADY finished designing the full visual choreography and math below. Do NOT rethink, restart, or repeat any analysis.",
    "Immediately translate your finalized design notes into the exact runnable output requested in the system prompt (a single closed ```js ... ``` or ```json ... ``` code block, or <<<SEARCH ... === ... >>> patch blocks when editing):",
    "",
    "<finalized_design_notes>",
    excerpt,
    "</finalized_design_notes>"
  ].join("\n");
}

function shouldTriggerThinkingHandoff({ mode, contentLen, reasoningLen, thinkingStartMs, nowMs, maxThinkingChars, maxThinkingMs }) {
  if (contentLen > 0 || reasoningLen <= 0 || !thinkingStartMs) return false;
  const elapsed = nowMs - thinkingStartMs;
  const charHardCap = maxThinkingChars ?? (mode === "deep" ? 5500 : 2400);
  const timeHardCap = maxThinkingMs ?? (mode === "deep" ? 55000 : 25000);
  const softCharCap = Math.round(charHardCap * 0.69);
  const softTimeCap = Math.round(timeHardCap * 0.58);
  if (reasoningLen >= charHardCap) return true;
  if (elapsed >= timeHardCap && reasoningLen >= 400) return true;
  if (reasoningLen >= softCharCap && elapsed >= softTimeCap) return true;
  return false;
}

function pickInitialMaxTokens(modelName, mode, maxTokensOverride) {
  if (maxTokensOverride) return maxTokensOverride;
  const name = String(modelName || "");
  if (/deepseek-chat/i.test(name)) return 8192;
  if (isReasoningModelName(name)) return mode === "deep" ? 32768 : 16384;
  return mode === "deep" ? 16384 : 8192;
}

export function normalizeChatCompletionsUrl(baseUrl) {
  const clean = String(baseUrl || "https://api.openai.com/v1").trim().replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(clean) ? clean : `${clean}/chat/completions`;
}

export function spliceContinuation(prev, next) {
  let tail = String(next || "");
  if (!tail) return prev;
  // If `prev` already has an unclosed opening code fence and model re-opened ```js, strip the duplicate fence
  const fenceCount = (prev.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) {
    tail = tail.replace(/^\s*```(?:js|javascript|mjs|json)?\s*\r?\n/i, "");
  }
  const maxOverlap = Math.min(200, prev.length, tail.length);
  for (let k = maxOverlap; k >= 12; k--) {
    if (prev.endsWith(tail.slice(0, k))) {
      return prev + tail.slice(k);
    }
  }
  return prev + tail;
}

async function readOpenAiStreamOrJson(
  res,
  {
    idleTimeoutMs = 90000,
    controller,
    userSignal = null,
    handoffSignal = null,
    onProgress,
    mode = "fast",
    allowThinkingHandoff = true,
    maxThinkingChars = null,
    maxThinkingMs = null
  } = {}
) {
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    if (data?.error?.message) throw new Error(data.error.message);
    const choice = data?.choices?.[0];
    const msg = choice?.message || {};
    const thinkingText = String(msg.reasoning_content || msg.reasoning || "");
    const content = typeof msg.content === "string" ? msg.content : "";
    if (thinkingText) onProgress?.({ stage: "thinking", chars: thinkingText.length, thinkingDelta: thinkingText });
    if (content) onProgress?.({ stage: "streaming", chars: content.length, reasoningChars: thinkingText.length, codeDelta: content });
    return {
      content,
      thinkingText,
      reasoningLen: thinkingText.length,
      finishReason: choice?.finish_reason || null
    };
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    const text = await res.text();
    const data = JSON.parse(text);
    const choice = data?.choices?.[0];
    const thinkingText = String(choice?.message?.reasoning_content || choice?.message?.reasoning || "");
    const content = typeof choice?.message?.content === "string" ? choice.message.content : "";
    if (thinkingText) onProgress?.({ stage: "thinking", chars: thinkingText.length, thinkingDelta: thinkingText });
    if (content) onProgress?.({ stage: "streaming", chars: content.length, reasoningChars: thinkingText.length, codeDelta: content });
    return {
      content,
      thinkingText,
      reasoningLen: thinkingText.length,
      finishReason: choice?.finish_reason || null
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  let rawAll = "";
  let sawDataLine = false;
  let content = "";
  let thinkingText = "";
  let pendingThinkingDelta = "";
  let pendingCodeDelta = "";
  let reasoningLen = 0;
  let thinkingStartMs = 0;
  let finishReason = null;
  let idleTimedOut = false;
  let manualHandoff = false;
  let idleTimer = null;
  let lastEmitMs = 0;

  const emitStreamProgress = (force = false) => {
    if (typeof onProgress !== "function") return;
    const now = Date.now();
    const pendingSize = pendingThinkingDelta.length + pendingCodeDelta.length;
    if (!force && now - lastEmitMs < 200 && pendingSize < 240) return;
    if (!pendingSize && !force) return;
    lastEmitMs = now;
    const tDelta = pendingThinkingDelta;
    const cDelta = pendingCodeDelta;
    pendingThinkingDelta = "";
    pendingCodeDelta = "";
    if (content.length > 0 || cDelta) {
      onProgress({
        stage: "streaming",
        chars: content.length,
        reasoningChars: reasoningLen,
        ...(tDelta ? { thinkingDelta: tDelta } : {}),
        ...(cDelta ? { codeDelta: cDelta } : {})
      });
    } else if (reasoningLen > 0 || tDelta) {
      onProgress({
        stage: "thinking",
        chars: reasoningLen,
        ...(tDelta ? { thinkingDelta: tDelta } : {})
      });
    }
  };

  const onManualHandoff = () => {
    if (!allowThinkingHandoff || content.trim().length > 0) return;
    manualHandoff = true;
    try { controller?.abort(); } catch {}
  };
  if (allowThinkingHandoff && handoffSignal) {
    if (handoffSignal.aborted && content.trim().length === 0) {
      manualHandoff = true;
      try { controller?.abort(); } catch {}
    } else {
      handoffSignal.addEventListener("abort", onManualHandoff, { once: true });
    }
  }

  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimedOut = true;
      try { controller?.abort(); } catch {}
    }, idleTimeoutMs);
  };
  resetIdle();

  try {
    while (true) {
      if (manualHandoff && allowThinkingHandoff && !content.trim()) {
        emitStreamProgress(true);
        clearTimeout(idleTimer);
        try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
        return { content: "", thinkingText, reasoningLen, finishReason: "thinking_handoff", handoffReason: "manual" };
      }
      const { value, done } = await reader.read();
      if (done) break;
      resetIdle();
      const chunk = decoder.decode(value, { stream: true });
      buf += chunk;
      if (!sawDataLine && rawAll.length < 262144) rawAll += chunk;

      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":")) continue;
        if (!trimmed.startsWith("data:")) continue;
        sawDataLine = true;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        if (payload === "[DONE]") {
          emitStreamProgress(true);
          clearTimeout(idleTimer);
          try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
          return { content, thinkingText, reasoningLen, finishReason };
        }
        let parsed = null;
        try { parsed = JSON.parse(payload); } catch { continue; }
        if (parsed?.error?.message) {
          throw new Error(parsed.error.message);
        }
        const choice = parsed?.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta || {};
        if (typeof delta.content === "string" && delta.content.length > 0) {
          content += delta.content;
          pendingCodeDelta += delta.content;
        } else if (!content && typeof choice.message?.content === "string" && choice.message.content.length > 0) {
          content = choice.message.content;
          pendingCodeDelta += choice.message.content;
        }
        const rChunk = delta.reasoning_content || delta.reasoning;
        if (typeof rChunk === "string" && rChunk.length > 0) {
          if (!thinkingStartMs) thinkingStartMs = Date.now();
          reasoningLen += rChunk.length;
          thinkingText = appendThinkingCap(thinkingText, rChunk);
          pendingThinkingDelta += rChunk;
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
        emitStreamProgress(false);

        if (
          allowThinkingHandoff &&
          (manualHandoff || shouldTriggerThinkingHandoff({
            mode,
            contentLen: content.length,
            reasoningLen,
            thinkingStartMs,
            nowMs: Date.now(),
            maxThinkingChars,
            maxThinkingMs
          }))
        ) {
          emitStreamProgress(true);
          clearTimeout(idleTimer);
          try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
          try { controller?.abort(); } catch {}
          return {
            content: "",
            thinkingText,
            reasoningLen,
            finishReason: "thinking_handoff",
            handoffReason: manualHandoff ? "manual" : "auto_budget"
          };
        }
      }
    }
    const tail = decoder.decode();
    if (tail) buf += tail;
    if (buf.trim().startsWith("data:")) {
      const payload = buf.trim().slice(5).trim();
      if (payload && payload !== "[DONE]") {
        try {
          const parsed = JSON.parse(payload);
          const choice = parsed?.choices?.[0];
          if (typeof choice?.delta?.content === "string" && choice.delta.content.length > 0) {
            content += choice.delta.content;
            pendingCodeDelta += choice.delta.content;
          }
          if (choice?.finish_reason) finishReason = choice.finish_reason;
        } catch {}
      }
    }
    emitStreamProgress(true);
    // Fallback: proxy returned JSON with non-JSON Content-Type
    if (!sawDataLine && rawAll.trim().startsWith("{")) {
      try {
        const data = JSON.parse(rawAll);
        if (data?.error?.message) throw new Error(data.error.message);
        const choice = data?.choices?.[0];
        const fallbackThinking = String(choice?.message?.reasoning_content || choice?.message?.reasoning || "");
        const fallbackContent = typeof choice?.message?.content === "string" ? choice.message.content : "";
        if (fallbackThinking) onProgress?.({ stage: "thinking", chars: fallbackThinking.length, thinkingDelta: fallbackThinking });
        if (fallbackContent) onProgress?.({ stage: "streaming", chars: fallbackContent.length, reasoningChars: fallbackThinking.length, codeDelta: fallbackContent });
        return {
          content: fallbackContent,
          thinkingText: fallbackThinking,
          reasoningLen: fallbackThinking.length,
          finishReason: choice?.finish_reason || null
        };
      } catch (e) {
        if (e?.message && !/JSON/i.test(e.message)) throw e;
      }
    }
    return { content, thinkingText, reasoningLen, finishReason };
  } catch (err) {
    emitStreamProgress(true);
    if (userSignal?.aborted) throw makeCancelledError();
    if (manualHandoff && allowThinkingHandoff && !content.trim()) {
      return { content: "", thinkingText, reasoningLen, finishReason: "thinking_handoff", handoffReason: "manual" };
    }
    if (content.trim().length >= 160) {
      return { content, thinkingText, reasoningLen, finishReason: "length", salvagedTimeout: true };
    }
    if (allowThinkingHandoff && !content.trim() && thinkingText.trim().length >= 400) {
      return { content: "", thinkingText, reasoningLen, finishReason: "thinking_handoff", handoffReason: "timeout_salvage", salvagedTimeout: true };
    }
    if (idleTimedOut) {
      const e = new Error(`上游模型响应空闲超时 (${Math.round(idleTimeoutMs / 1000)}s 无数据回传)`);
      e.code = "STREAM_IDLE_TIMEOUT";
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(idleTimer);
    handoffSignal?.removeEventListener?.("abort", onManualHandoff);
  }
}

async function singleOpenAiChatTurn(
  cfg,
  system,
  messages,
  {
    mode = "fast",
    maxTokensOverride = null,
    timeoutMs = 150000,
    idleTimeoutMs = null,
    maxNetTries = 3,
    onProgress,
    signal = null,
    handoffSignal = null,
    thinkingOverride = null,
    allowThinkingHandoff = true,
    maxThinkingChars = null,
    maxThinkingMs = null,
    temperature = null
  } = {}
) {
  throwIfAborted(signal);
  const apiKey = String(cfg.apiKey || "").trim().replace(/^Bearer\s+/i, "");
  if (!apiKey) {
    const err = new Error("未配置 OpenAI 兼容 API Key，请在 AI 配置中填写后重试");
    err.nonRetryable = true;
    throw err;
  }
  const isResponses = cfg.openaiApi === "responses"; // PixelPipeline: POST /responses (pp-responses.mjs)
  const rs = {};
  const url = isResponses ? normalizeResponsesUrl(cfg.baseUrl) : normalizeChatCompletionsUrl(cfg.baseUrl);
  const model = String(cfg.model || "gpt-4o-mini").trim();
  const isReasoner = isReasoningModelName(model);
  const forceDisableThinking = thinkingOverride === "disabled";

  // Vendor-specific fast-mode / handoff thinking controls (~2-4x faster; auto-dropped cleanly if gateway returns HTTP 400)
  const disableThinkingObj = (mode === "fast" || forceDisableThinking) && (
    ((/deepseek\.com/i.test(url) || /deepseek-flash|deepseek-v3/i.test(model)) && !/reasoner/i.test(model))
    || (/bigmodel\.cn/i.test(url) && /glm-4\.[5-9]/i.test(model))
    || /glm-4\.[5-9]|minimax-m\d/i.test(model)
    || forceDisableThinking
  );
  const disableQwenThinking = (mode === "fast" || forceDisableThinking) && /\bqwen3/i.test(model);
  const useLowReasoningEffort = (mode === "fast" || forceDisableThinking) && !disableThinkingObj && !disableQwenThinking
    && /\b(?:o[34](?:[-_.]|$)|gpt-5(?:[-_.]|$)|gemini-2\.5|gemini-3)/i.test(model);

  let useStream = true;
  let tokenField = /\b(?:o[134](?:[-_.]|$)|gpt-5(?:[-_.]|$))/i.test(model) ? "max_completion_tokens" : "max_tokens";
  let tokenLimit = pickInitialMaxTokens(model, mode, maxTokensOverride);
  let includeTemp = !isReasoner || disableThinkingObj || disableQwenThinking;
  let thinkingOpt = disableThinkingObj ? { type: "disabled" } : null;
  let enableThinkingOpt = disableQwenThinking ? false : null;
  let reasoningEffortOpt = useLowReasoningEffort ? "low" : null;
  let adaptCount = 0;

  let lastErr = null;
  for (let netTry = 1; netTry <= maxNetTries; netTry++) {
    throwIfAborted(signal);
    const payload = {
      model,
      stream: useStream,
      messages: [{ role: "system", content: system }, ...messages]
    };
    if (tokenLimit && tokenField) payload[tokenField] = tokenLimit;
    if (includeTemp) payload.temperature = Number.isFinite(Number(temperature)) ? Number(temperature) : 0.4;
    if (thinkingOpt) payload.thinking = thinkingOpt;
    if (enableThinkingOpt !== null) payload.enable_thinking = enableThinkingOpt;
    if (reasoningEffortOpt) payload.reasoning_effort = reasoningEffortOpt;

    const linked = linkAbortController(signal, timeoutMs);

    try {
      asked(); // PixelPipeline
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: useStream ? "text/event-stream, application/json" : "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(isResponses ? chatPayloadToResponses(payload, rs) : payload),
        signal: linked.controller.signal
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        let apiMsg = "";
        try {
          const parsed = JSON.parse(errBody);
          apiMsg = parsed?.error?.message || parsed?.message || "";
        } catch {
          apiMsg = errBody.slice(0, 240).trim();
        }
        const status = res.status;

        // Auto-negotiate HTTP 400 parameter quirks (max_completion_tokens / max_tokens cap / temperature / thinking / stream)
        if (status === 400 && adaptCount < 4) {
          let adapted = false;
          if (/max_completion_tokens/i.test(apiMsg) && tokenField === "max_tokens") {
            tokenField = "max_completion_tokens";
            adapted = true;
          } else if (/(?:max_tokens|max_completion_tokens)/i.test(apiMsg) && tokenLimit) {
            const capMatch = apiMsg.match(/(?:<=|maximum(?:\s+allowed)?(?:\s+is)?|at most|must be less than or equal to|range[^0-9]*\d+\s*,\s*|limit[^0-9]*)\s*(\d{3,6})/i);
            const parsedCap = capMatch ? Number(capMatch[1]) : 0;
            if (parsedCap >= 1024 && parsedCap < tokenLimit) {
              tokenLimit = parsedCap;
            } else {
              tokenLimit = null; // Omit max_tokens so provider uses its native ceiling
            }
            adapted = true;
          }
          if (/temperature/i.test(apiMsg) && includeTemp) {
            includeTemp = false;
            adapted = true;
          }
          if (/enable_thinking/i.test(apiMsg) && enableThinkingOpt !== null) {
            enableThinkingOpt = null;
            adapted = true;
          }
          if (/reasoning_effort/i.test(apiMsg) && reasoningEffortOpt) {
            reasoningEffortOpt = null;
            adapted = true;
          }
          if (/thinking/i.test(apiMsg) && thinkingOpt) {
            thinkingOpt = null;
            adapted = true;
          }
          if (/\bstream\b/i.test(apiMsg) && useStream) {
            useStream = false;
            adapted = true;
          }
          if (isResponses && adaptResponsesParams(apiMsg, rs)) adapted = true;
          if (adapted) {
            adaptCount++;
            netTry--; // Parameter adaptation does not consume network retry budget
            continue;
          }
        }

        if (!isResponses) apiMsg += responsesHint(apiMsg); // PixelPipeline: site only takes /responses → say where to switch

        // Non-retryable client/auth errors fail fast with clear diagnostics
        if (status === 401 || status === 403) {
          const err = new Error(`API 鉴权失败 (HTTP ${status}): ${apiMsg || "请检查 API Key 是否有效"}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 402) {
          const err = new Error(`API 余额不足 (HTTP 402): ${apiMsg || "请检查账户额度"}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 404) {
          const err = new Error(`API 地址或模型不存在 (HTTP 404): ${apiMsg || url}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 400) {
          const err = new Error(`API 请求参数被拒绝 (HTTP 400): ${apiMsg || "请检查模型名称与 Base URL"}`);
          err.nonRetryable = true;
          throw err;
        }

        // Transient rate-limit / gateway / upstream errors -> retry with backoff
        const retryableStatus = status === 408 || status === 429 || (status >= 500 && status <= 599);
        const err = new Error(apiMsg ? `HTTP ${status}: ${apiMsg}` : `HTTP ${status}`);
        if (!retryableStatus) err.nonRetryable = true;
        throw err;
      }

      return await readOpenAiStreamOrJson(isResponses ? await responsesToChatShape(res) : res, { // PixelPipeline
        idleTimeoutMs: idleTimeoutMs ? Math.min(idleTimeoutMs, timeoutMs) : Math.min(90000, timeoutMs),
        controller: linked.controller,
        userSignal: signal,
        handoffSignal,
        onProgress,
        mode,
        allowThinkingHandoff,
        maxThinkingChars,
        maxThinkingMs
      });
    } catch (err) {
      if (signal?.aborted || err?.code === "CANCELLED") throw makeCancelledError();
      if (err?.nonRetryable) throw err;
      const isAbort = err?.name === "AbortError" && err?.code !== "STREAM_IDLE_TIMEOUT";
      const isStreamIdle = err?.code === "STREAM_IDLE_TIMEOUT";
      const code = err?.cause?.code || err?.code || "";
      lastErr = isAbort
        ? new Error(`上游 API 响应超时 (${Math.round(timeoutMs / 1000)}s)`)
        : (isStreamIdle ? err : new Error(`网络/流式连接中断 (${code || err?.message || "fetch failed"})`));
      // Do NOT silently repeat a full 150s timeout 3x inside the inner network loop (prevents 500s+ stalls)
      if (!isAbort && !isStreamIdle && netTry < maxNetTries) {
        const delay = 800 * netTry + Math.floor(Math.random() * 400);
        await sleepAbortable(delay, signal);
        continue;
      }
      throw new Error(
        (!isAbort && !isStreamIdle && maxNetTries > 1)
          ? `${lastErr.message}，已自动重试 ${maxNetTries} 次，请检查网络或中转网关稳定性`
          : lastErr.message
      );
    } finally {
      linked.cleanup();
    }
  }
  throw lastErr || new Error("网络请求失败，请重试");
}

export async function callOpenAiCompatible(
  cfg,
  system,
  messages,
  {
    mode = "fast",
    maxTokensOverride = null,
    timeoutMs = 150000,
    idleTimeoutMs = null,
    maxNetTries = 3,
    allowContinue = true,
    onProgress,
    signal = null,
    handoffSignal = null,
    forceDisableThinking: initialDisableThinking = false,
    maxThinkingChars = null,
    maxThinkingMs = null,
    temperature = null
  } = {}
) {
  const workingMsgs = [...messages];
  let accumulated = "";
  let finishReason = null;
  let reasoningLen = 0;
  let handedOff = Boolean(initialDisableThinking);
  let forceDisableThinking = Boolean(initialDisableThinking);
  const maxContinues = allowContinue ? 2 : 0;

  for (let cont = 0; cont <= maxContinues; cont++) {
    throwIfAborted(signal);
    if (cont > 0) onProgress?.({ stage: "continue", round: cont });
    const turn = await singleOpenAiChatTurn(cfg, system, workingMsgs, {
      mode: forceDisableThinking ? "fast" : mode,
      maxTokensOverride,
      timeoutMs,
      idleTimeoutMs,
      maxNetTries,
      onProgress,
      signal,
      handoffSignal: handedOff ? null : handoffSignal,
      thinkingOverride: forceDisableThinking ? "disabled" : null,
      allowThinkingHandoff: !handedOff,
      maxThinkingChars,
      maxThinkingMs,
      temperature
    });
    reasoningLen += turn.reasoningLen || 0;
    finishReason = turn.finishReason;

    // Zero-waste Thinking-to-Code Handoff: preserve everything the model thought & switch straight to code output!
    const isManualHandoff = turn.handoffReason === "manual" && finishReason === "thinking_handoff";
    if (
      !accumulated.trim() &&
      !(turn.content || "").trim() &&
      (Boolean(turn.thinkingText?.trim()) || isManualHandoff) &&
      !handedOff &&
      (finishReason === "thinking_handoff" || finishReason === "length" || finishReason === "stop" || !finishReason)
    ) {
      handedOff = true;
      forceDisableThinking = true;
      onProgress?.({
        stage: "handoff",
        chars: reasoningLen,
        handoffReason: turn.handoffReason || (finishReason === "length" ? "max_tokens" : "auto_budget")
      });
      const handoffText = buildThinkingHandoffMessage(turn.thinkingText);
      const lastMsg = workingMsgs[workingMsgs.length - 1];
      if (lastMsg?.role === "user") {
        workingMsgs[workingMsgs.length - 1] = { role: "user", content: `${lastMsg.content}\n\n${handoffText}` };
      } else {
        workingMsgs.push({ role: "user", content: handoffText });
      }
      cont = -1; // Handoff consumes its own code-emission phase without stealing continuation rounds
      continue;
    }

    if (!accumulated) {
      accumulated = turn.content || "";
    } else if (turn.content) {
      accumulated = spliceContinuation(accumulated, turn.content);
    }

    if (finishReason !== "length") break;

    if (!accumulated.trim()) {
      const err = new Error("模型思考过程耗尽了输出额度（未输出代码），正在切换精简提示重试");
      err.code = "REASONING_EXHAUSTED";
      throw err;
    }

    // Already got partial code -> automatically ask model to continue from exact cutoff
    if (cont < maxContinues) {
      workingMsgs.push(
        { role: "assistant", content: accumulated },
        {
          role: "user",
          content:
            "Your previous response was cut off by max_tokens. Continue IMMEDIATELY from the exact last character without repeating any already-written code, finish the remaining lines concisely, and close the ``` code fence."
        }
      );
    }
  }

  if (!accumulated.trim()) {
    const err = new Error(reasoningLen > 0 ? "模型仅输出了思考过程而未返回代码" : "模型返回为空");
    err.code = reasoningLen > 0 ? "REASONING_EXHAUSTED" : "EMPTY_OUTPUT";
    throw err;
  }
  if (finishReason === "length") {
    const err = new Error("模型输出超过长度（自动续写 2 次后仍未收尾）");
    err.code = "TRUNCATED";
    throw err;
  }
  return accumulated;
}

export function normalizeAnthropicMessagesUrl(baseUrl) {
  const clean = String(baseUrl || "https://api.anthropic.com").trim().replace(/\/+$/, "");
  if (/\/messages$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/messages`;
  return `${clean}/v1/messages`;
}

function extractAnthropicTextBlocks(contentArr) {
  if (!Array.isArray(contentArr)) {
    return { content: typeof contentArr === "string" ? contentArr : "", thinkingText: "", reasoningLen: 0 };
  }
  let content = "";
  let thinkingText = "";
  let reasoningLen = 0;
  for (const blk of contentArr) {
    if (!blk || typeof blk !== "object") continue;
    if (blk.type === "text" && typeof blk.text === "string") content += blk.text;
    else if (blk.type === "thinking" && typeof blk.thinking === "string") {
      reasoningLen += blk.thinking.length;
      thinkingText = appendThinkingCap(thinkingText, blk.thinking);
    }
  }
  return { content, thinkingText, reasoningLen };
}

async function readAnthropicStreamOrJson(
  res,
  {
    idleTimeoutMs = 90000,
    controller,
    userSignal = null,
    handoffSignal = null,
    onProgress,
    mode = "fast",
    allowThinkingHandoff = true,
    maxThinkingChars = null,
    maxThinkingMs = null
  } = {}
) {
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    if (data?.error?.message) throw new Error(data.error.message);
    const { content, thinkingText, reasoningLen } = extractAnthropicTextBlocks(data?.content);
    if (thinkingText) onProgress?.({ stage: "thinking", chars: reasoningLen, thinkingDelta: thinkingText });
    if (content) onProgress?.({ stage: "streaming", chars: content.length, reasoningChars: reasoningLen, codeDelta: content });
    return { content, thinkingText, reasoningLen, stopReason: data?.stop_reason || null, model: data?.model || "" };
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    const data = JSON.parse(await res.text());
    if (data?.error?.message) throw new Error(data.error.message);
    const { content, thinkingText, reasoningLen } = extractAnthropicTextBlocks(data?.content);
    if (thinkingText) onProgress?.({ stage: "thinking", chars: reasoningLen, thinkingDelta: thinkingText });
    if (content) onProgress?.({ stage: "streaming", chars: content.length, reasoningChars: reasoningLen, codeDelta: content });
    return { content, thinkingText, reasoningLen, stopReason: data?.stop_reason || null, model: data?.model || "" };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  let rawAll = "";
  let sawDataLine = false;
  let content = "";
  let thinkingText = "";
  let pendingThinkingDelta = "";
  let pendingCodeDelta = "";
  let reasoningLen = 0;
  let thinkingStartMs = 0;
  let stopReason = null;
  let respModel = "";
  let idleTimedOut = false;
  let manualHandoff = false;
  let idleTimer = null;
  let lastEmitMs = 0;

  const emitStreamProgress = (force = false) => {
    if (typeof onProgress !== "function") return;
    const now = Date.now();
    const pendingSize = pendingThinkingDelta.length + pendingCodeDelta.length;
    if (!force && now - lastEmitMs < 200 && pendingSize < 240) return;
    if (!pendingSize && !force) return;
    lastEmitMs = now;
    const tDelta = pendingThinkingDelta;
    const cDelta = pendingCodeDelta;
    pendingThinkingDelta = "";
    pendingCodeDelta = "";
    if (content.length > 0 || cDelta) {
      onProgress({
        stage: "streaming",
        chars: content.length,
        reasoningChars: reasoningLen,
        ...(tDelta ? { thinkingDelta: tDelta } : {}),
        ...(cDelta ? { codeDelta: cDelta } : {})
      });
    } else if (reasoningLen > 0 || tDelta) {
      onProgress({
        stage: "thinking",
        chars: reasoningLen,
        ...(tDelta ? { thinkingDelta: tDelta } : {})
      });
    }
  };

  const onManualHandoff = () => {
    if (!allowThinkingHandoff || content.trim().length > 0) return;
    manualHandoff = true;
    try { controller?.abort(); } catch {}
  };
  if (allowThinkingHandoff && handoffSignal) {
    if (handoffSignal.aborted && content.trim().length === 0) {
      manualHandoff = true;
      try { controller?.abort(); } catch {}
    } else {
      handoffSignal.addEventListener("abort", onManualHandoff, { once: true });
    }
  }

  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimedOut = true;
      try { controller?.abort(); } catch {}
    }, idleTimeoutMs);
  };
  resetIdle();

  try {
    while (true) {
      if (manualHandoff && allowThinkingHandoff && !content.trim()) {
        emitStreamProgress(true);
        clearTimeout(idleTimer);
        try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
        return { content: "", thinkingText, reasoningLen, stopReason: "thinking_handoff", handoffReason: "manual", model: respModel };
      }
      const { value, done } = await reader.read();
      if (done) break;
      resetIdle();
      const chunk = decoder.decode(value, { stream: true });
      buf += chunk;
      if (!sawDataLine && rawAll.length < 262144) rawAll += chunk;

      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":") || trimmed.startsWith("event:")) continue;
        if (!trimmed.startsWith("data:")) continue;
        sawDataLine = true;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let ev = null;
        try { ev = JSON.parse(payload); } catch { continue; }
        if (ev?.type === "error" || ev?.error?.message) {
          throw new Error(ev?.error?.message || ev?.message || "Anthropic SSE stream error");
        }
        if (ev?.type === "message_start" && ev?.message?.model) {
          respModel = ev.message.model;
        } else if (ev?.type === "content_block_delta") {
          const d = ev.delta || {};
          if (d.type === "text_delta" && typeof d.text === "string" && d.text.length > 0) {
            content += d.text;
            pendingCodeDelta += d.text;
          } else if (d.type === "thinking_delta" && typeof d.thinking === "string" && d.thinking.length > 0) {
            if (!thinkingStartMs) thinkingStartMs = Date.now();
            reasoningLen += d.thinking.length;
            thinkingText = appendThinkingCap(thinkingText, d.thinking);
            pendingThinkingDelta += d.thinking;
          }
          emitStreamProgress(false);
        } else if (ev?.type === "content_block_start") {
          const cb = ev.content_block;
          if (cb?.type === "text" && cb.text) {
            content += cb.text;
            pendingCodeDelta += cb.text;
            emitStreamProgress(false);
          } else if (cb?.type === "thinking" && typeof cb.thinking === "string" && cb.thinking.length > 0) {
            if (!thinkingStartMs) thinkingStartMs = Date.now();
            reasoningLen += cb.thinking.length;
            thinkingText = appendThinkingCap(thinkingText, cb.thinking);
            pendingThinkingDelta += cb.thinking;
            emitStreamProgress(false);
          }
        } else if (ev?.type === "message_delta") {
          if (ev?.delta?.stop_reason) stopReason = ev.delta.stop_reason;
        } else if (ev?.type === "message_stop") {
          emitStreamProgress(true);
          clearTimeout(idleTimer);
          try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
          return { content, thinkingText, reasoningLen, stopReason, model: respModel };
        }

        if (
          allowThinkingHandoff &&
          (manualHandoff || shouldTriggerThinkingHandoff({
            mode,
            contentLen: content.length,
            reasoningLen,
            thinkingStartMs,
            nowMs: Date.now(),
            maxThinkingChars,
            maxThinkingMs
          }))
        ) {
          emitStreamProgress(true);
          clearTimeout(idleTimer);
          try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {}
          try { controller?.abort(); } catch {}
          return {
            content: "",
            thinkingText,
            reasoningLen,
            stopReason: "thinking_handoff",
            handoffReason: manualHandoff ? "manual" : "auto_budget",
            model: respModel
          };
        }
      }
    }
    emitStreamProgress(true);
    if (!sawDataLine && rawAll.trim().startsWith("{")) {
      try {
        const data = JSON.parse(rawAll);
        if (data?.error?.message) throw new Error(data.error.message);
        const extracted = extractAnthropicTextBlocks(data?.content);
        if (extracted.thinkingText) onProgress?.({ stage: "thinking", chars: extracted.reasoningLen, thinkingDelta: extracted.thinkingText });
        if (extracted.content) onProgress?.({ stage: "streaming", chars: extracted.content.length, reasoningChars: extracted.reasoningLen, codeDelta: extracted.content });
        return {
          content: extracted.content,
          thinkingText: extracted.thinkingText,
          reasoningLen: extracted.reasoningLen,
          stopReason: data?.stop_reason || null,
          model: data?.model || ""
        };
      } catch (e) {
        if (e?.message && !/JSON/i.test(e.message)) throw e;
      }
    }
    return { content, thinkingText, reasoningLen, stopReason, model: respModel };
  } catch (err) {
    emitStreamProgress(true);
    if (userSignal?.aborted) throw makeCancelledError();
    if (manualHandoff && allowThinkingHandoff && !content.trim()) {
      return { content: "", thinkingText, reasoningLen, stopReason: "thinking_handoff", handoffReason: "manual", model: respModel };
    }
    // Zero-waste salvage: preserve already-streamed code or thinking design notes instead of discarding!
    if (content.trim().length >= 160) {
      return { content, thinkingText, reasoningLen, stopReason: "max_tokens", model: respModel, salvagedTimeout: true };
    }
    if (allowThinkingHandoff && !content.trim() && thinkingText.trim().length >= 400) {
      return { content: "", thinkingText, reasoningLen, stopReason: "thinking_handoff", handoffReason: "timeout_salvage", model: respModel, salvagedTimeout: true };
    }
    if (idleTimedOut) {
      const e = new Error(`Anthropic 兼容 API 响应空闲超时 (${Math.round(idleTimeoutMs / 1000)}s 无数据回传)`);
      e.code = "STREAM_IDLE_TIMEOUT";
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(idleTimer);
    handoffSignal?.removeEventListener?.("abort", onManualHandoff);
  }
}

async function singleAnthropicTurn(
  cfg,
  system,
  messages,
  {
    mode = "fast",
    maxTokensOverride = null,
    timeoutMs = 150000,
    idleTimeoutMs = null,
    maxNetTries = 3,
    onProgress,
    signal = null,
    handoffSignal = null,
    thinkingOverride = null,
    allowThinkingHandoff = true,
    maxThinkingChars = null,
    maxThinkingMs = null,
    temperature = null
  } = {}
) {
  throwIfAborted(signal);
  const apiKey = String(cfg.anthropicApiKey || "").trim().replace(/^Bearer\s+/i, "");
  if (!apiKey) {
    const err = new Error("未配置 Anthropic 兼容 API Key，请在 AI 配置中填写后重试");
    err.nonRetryable = true;
    throw err;
  }
  const url = normalizeAnthropicMessagesUrl(cfg.anthropicBaseUrl);
  const model = String(cfg.anthropicModel || "claude-sonnet-4-20250514").trim();
  const version = String(cfg.anthropicVersion || "2023-06-01").trim() || "2023-06-01";
  const isReasoner = isReasoningModelName(model);

  // Anthropic messages must start with user and avoid consecutive same-role messages
  const cleanMsgs = [];
  for (const m of messages) {
    const role = m.role === "assistant" ? "assistant" : "user";
    const text = String(m.content || "");
    if (cleanMsgs.length && cleanMsgs[cleanMsgs.length - 1].role === role) {
      cleanMsgs[cleanMsgs.length - 1].content += `\n\n${text}`;
    } else {
      cleanMsgs.push({ role, content: text });
    }
  }

  let useStream = true;
  const isProbe = Boolean(maxTokensOverride && maxTokensOverride <= 256);
  let thinkingOpt = null;
  if (thinkingOverride === "disabled" || isProbe || mode === "fast") {
    thinkingOpt = { type: "disabled" };
  } else if (mode === "deep" && isReasoner) {
    // Cap thinking budget so reasoning models (MiniMax-M4 / Claude / GLM / DeepSeek) never starve code output!
    thinkingOpt = { type: "enabled", budget_tokens: thinkingOverride === "compact" ? 1024 : 2048 };
  }

  let tokenLimit = maxTokensOverride || (mode === "deep" ? 16384 : 8192);
  if (thinkingOpt?.type === "enabled") {
    tokenLimit = Math.max(tokenLimit, thinkingOpt.budget_tokens + 12288);
  }
  // Anthropic API forbids custom temperature when extended thinking is enabled
  let includeTemp = thinkingOpt?.type !== "enabled" && (!isReasoner || thinkingOpt?.type === "disabled");
  let useBearerHeader = false;
  let adaptCount = 0;

  let lastErr = null;
  for (let netTry = 1; netTry <= maxNetTries; netTry++) {
    throwIfAborted(signal);
    const payload = {
      model,
      max_tokens: tokenLimit,
      stream: useStream,
      ...(system ? { system } : {}),
      messages: cleanMsgs
    };
    if (includeTemp) payload.temperature = Number.isFinite(Number(temperature)) ? Number(temperature) : 0.4;
    if (thinkingOpt) payload.thinking = thinkingOpt;

    const headers = {
      "Content-Type": "application/json",
      Accept: useStream ? "text/event-stream, application/json" : "application/json",
      "anthropic-version": version,
      "x-api-key": apiKey
    };
    if (useBearerHeader) headers.Authorization = `Bearer ${apiKey}`;

    const linked = linkAbortController(signal, timeoutMs);

    try {
      asked(); // PixelPipeline
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: linked.controller.signal
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        let apiMsg = "";
        try {
          const parsed = JSON.parse(errBody);
          apiMsg = parsed?.error?.message || parsed?.message || "";
        } catch {
          apiMsg = errBody.slice(0, 240).trim();
        }
        const status = res.status;

        // Some third-party Anthropic-compatible gateways expect Authorization: Bearer alongside x-api-key
        if ((status === 401 || status === 403) && !useBearerHeader && /bearer|authorization/i.test(apiMsg)) {
          useBearerHeader = true;
          netTry--;
          continue;
        }

        if (status === 400 && adaptCount < 5) {
          let adapted = false;
          if (/thinking|budget_tokens/i.test(apiMsg) && thinkingOpt) {
            const minBudget = apiMsg.match(/(?:at least|>=|minimum)[^0-9]*(\d{3,5})/i);
            const maxBudget = apiMsg.match(/(?:at most|<=|maximum|less than)[^0-9]*(\d{3,5})/i);
            if (thinkingOpt.type === "enabled" && minBudget && Number(minBudget[1]) > thinkingOpt.budget_tokens && Number(minBudget[1]) <= 4096) {
              thinkingOpt = { type: "enabled", budget_tokens: Number(minBudget[1]) };
              tokenLimit = Math.max(tokenLimit, thinkingOpt.budget_tokens + 8192);
            } else if (thinkingOpt.type === "enabled" && maxBudget && Number(maxBudget[1]) >= 1024 && Number(maxBudget[1]) < thinkingOpt.budget_tokens) {
              thinkingOpt = { type: "enabled", budget_tokens: Number(maxBudget[1]) };
            } else {
              thinkingOpt = null;
            }
            adapted = true;
          }
          if (/max_tokens/i.test(apiMsg) && tokenLimit > 4096) {
            const capMatch = apiMsg.match(/(?:<=|maximum(?:\s+allowed)?(?:\s+is)?|at most|must be less than or equal to|range[^0-9]*\d+\s*,\s*|limit[^0-9]*)\s*(\d{3,6})/i);
            const parsedCap = capMatch ? Number(capMatch[1]) : 0;
            tokenLimit = parsedCap >= 1024 && parsedCap < tokenLimit ? parsedCap : 8192;
            if (thinkingOpt?.type === "enabled" && thinkingOpt.budget_tokens >= tokenLimit - 1024) {
              thinkingOpt = tokenLimit >= 4096 ? { type: "enabled", budget_tokens: 1024 } : null;
            }
            adapted = true;
          }
          if (/temperature/i.test(apiMsg) && includeTemp) {
            includeTemp = false;
            adapted = true;
          }
          if (/\bstream\b/i.test(apiMsg) && useStream) {
            useStream = false;
            adapted = true;
          }
          if (adapted) {
            adaptCount++;
            netTry--;
            continue;
          }
        }

        if (status === 401 || status === 403) {
          const err = new Error(`Anthropic API 鉴权失败 (HTTP ${status}): ${apiMsg || "请检查 API Key 是否有效"}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 402) {
          const err = new Error(`Anthropic API 余额不足 (HTTP 402): ${apiMsg || "请检查账户额度"}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 404) {
          const err = new Error(`Anthropic 接口或模型不存在 (HTTP 404): ${apiMsg || url}`);
          err.nonRetryable = true;
          throw err;
        }
        if (status === 400) {
          const err = new Error(`Anthropic 请求参数被拒绝 (HTTP 400): ${apiMsg || "请检查模型名称与 Base URL"}`);
          err.nonRetryable = true;
          throw err;
        }

        const retryableStatus = status === 408 || status === 429 || status === 529 || (status >= 500 && status <= 599);
        const err = new Error(apiMsg ? `HTTP ${status}: ${apiMsg}` : `HTTP ${status}`);
        if (!retryableStatus) err.nonRetryable = true;
        throw err;
      }

      return await readAnthropicStreamOrJson(res, {
        idleTimeoutMs: idleTimeoutMs ? Math.min(idleTimeoutMs, timeoutMs) : Math.min(90000, timeoutMs),
        controller: linked.controller,
        userSignal: signal,
        handoffSignal,
        onProgress,
        mode,
        allowThinkingHandoff,
        maxThinkingChars,
        maxThinkingMs
      });
    } catch (err) {
      if (signal?.aborted || err?.code === "CANCELLED") throw makeCancelledError();
      if (err?.nonRetryable) throw err;
      const isAbort = err?.name === "AbortError" && err?.code !== "STREAM_IDLE_TIMEOUT";
      const isStreamIdle = err?.code === "STREAM_IDLE_TIMEOUT";
      const code = err?.cause?.code || err?.code || "";
      lastErr = isAbort
        ? new Error(`Anthropic API 响应超时 (${Math.round(timeoutMs / 1000)}s)`)
        : (isStreamIdle ? err : new Error(`网络/流式连接中断 (${code || err?.message || "fetch failed"})`));
      // Never silently multiply a full turn timeout by 3x inside the inner network retry loop
      if (!isAbort && !isStreamIdle && netTry < maxNetTries) {
        const delay = 800 * netTry + Math.floor(Math.random() * 400);
        await sleepAbortable(delay, signal);
        continue;
      }
      throw new Error(
        (!isAbort && !isStreamIdle && maxNetTries > 1)
          ? `${lastErr.message}，已自动重试 ${maxNetTries} 次，请检查网络或中转网关稳定性`
          : lastErr.message
      );
    } finally {
      linked.cleanup();
    }
  }
  throw lastErr || new Error("Anthropic 网络请求失败，请重试");
}

export async function callAnthropicCompatible(
  cfg,
  system,
  messages,
  {
    mode = "fast",
    maxTokensOverride = null,
    timeoutMs = 150000,
    idleTimeoutMs = null,
    maxNetTries = 3,
    allowContinue = true,
    onProgress,
    signal = null,
    handoffSignal = null,
    forceDisableThinking: initialDisableThinking = false,
    maxThinkingChars = null,
    maxThinkingMs = null,
    temperature = null
  } = {}
) {
  const workingMsgs = [...messages];
  let accumulated = "";
  let stopReason = null;
  let reasoningLen = 0;
  let handedOff = Boolean(initialDisableThinking);
  let forceDisableThinking = Boolean(initialDisableThinking);
  const maxContinues = allowContinue ? 2 : 0;

  for (let cont = 0; cont <= maxContinues; cont++) {
    throwIfAborted(signal);
    if (cont > 0) onProgress?.({ stage: "continue", round: cont });
    const turn = await singleAnthropicTurn(cfg, system, workingMsgs, {
      mode: forceDisableThinking ? "fast" : mode,
      maxTokensOverride,
      timeoutMs,
      idleTimeoutMs,
      maxNetTries,
      onProgress,
      signal,
      handoffSignal: handedOff ? null : handoffSignal,
      thinkingOverride: forceDisableThinking ? "disabled" : null,
      allowThinkingHandoff: !handedOff,
      maxThinkingChars,
      maxThinkingMs,
      temperature
    });
    reasoningLen += turn.reasoningLen || 0;
    stopReason = turn.stopReason;

    // Zero-waste Thinking-to-Code Handoff: preserve the model's already-completed reasoning & jump straight to code!
    const isManualHandoff = turn.handoffReason === "manual" && stopReason === "thinking_handoff";
    if (
      !accumulated.trim() &&
      !(turn.content || "").trim() &&
      (Boolean(turn.thinkingText?.trim()) || isManualHandoff) &&
      !handedOff &&
      (stopReason === "thinking_handoff" || stopReason === "max_tokens" || stopReason === "end_turn" || !stopReason)
    ) {
      handedOff = true;
      forceDisableThinking = true;
      onProgress?.({
        stage: "handoff",
        chars: reasoningLen,
        handoffReason: turn.handoffReason || (stopReason === "max_tokens" ? "max_tokens" : "auto_budget")
      });
      const handoffText = buildThinkingHandoffMessage(turn.thinkingText);
      const lastMsg = workingMsgs[workingMsgs.length - 1];
      if (lastMsg?.role === "user") {
        workingMsgs[workingMsgs.length - 1] = { role: "user", content: `${lastMsg.content}\n\n${handoffText}` };
      } else {
        workingMsgs.push({ role: "user", content: handoffText });
      }
      cont = -1; // Handoff gets its full code-emission & continuation budget
      continue;
    }

    if (!accumulated) {
      accumulated = turn.content || "";
    } else if (turn.content) {
      accumulated = spliceContinuation(accumulated, turn.content);
    }

    if (stopReason !== "max_tokens") break;

    if (!accumulated.trim()) {
      const err = new Error("模型思考过程耗尽了输出额度（未输出代码），正在切换精简提示重试");
      err.code = "REASONING_EXHAUSTED";
      throw err;
    }

    if (cont < maxContinues) {
      workingMsgs.push(
        { role: "assistant", content: accumulated },
        {
          role: "user",
          content:
            "Your previous response was cut off by max_tokens. Continue IMMEDIATELY from the exact last character without repeating any already-written code, finish the remaining lines concisely, and close the ``` code fence."
        }
      );
    }
  }

  if (!accumulated.trim()) {
    const err = new Error(reasoningLen > 0 ? "模型仅输出了思考过程而未返回代码" : "模型返回为空");
    err.code = reasoningLen > 0 ? "REASONING_EXHAUSTED" : "EMPTY_OUTPUT";
    throw err;
  }
  if (stopReason === "max_tokens") {
    const err = new Error("模型输出超过长度（自动续写 2 次后仍未收尾）");
    err.code = "TRUNCATED";
    throw err;
  }
  return accumulated;
}

export function readClaudeDirectChannel(cfg = {}, mode = "fast", settingsPathOverride = null) {
  try {
    const p = settingsPathOverride || path.join(os.homedir(), ".claude", "settings.json");
    if (!fs.existsSync(p)) return null;
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    const env = j?.env || {};
    const base = String(env.ANTHROPIC_BASE_URL || "").trim();
    const token = String(env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || "").trim();
    if (!token || !base || !/^https?:\/\//i.test(base)) return null;

    if (/deepseek\.com/i.test(base)) {
      const dsModel = mode === "deep" ? "deepseek-reasoner" : "deepseek-chat";
      return {
        kind: "openai",
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: token,
        model: dsModel,
        label: `${dsModel} (Claude配置直连)`
      };
    }

    let host = "";
    try { host = new URL(base).hostname; } catch {}
    // Keep official Anthropic Claude endpoints on native Claude CLI (OAuth / subscription auth)
    if (!host || /^api\.anthropic\.com$/i.test(host)) return null;

    const cliModel = String(cfg?.cliModel || "sonnet").trim().toLowerCase();
    let rawModel = "";
    if (cliModel === "haiku") {
      rawModel = env.ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME || env.ANTHROPIC_DEFAULT_HAIKU_MODEL || env.ANTHROPIC_MODEL || j?.model || "";
    } else if (cliModel === "opus") {
      rawModel = env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME || env.ANTHROPIC_DEFAULT_OPUS_MODEL || env.ANTHROPIC_MODEL || j?.model || "";
    } else if (cliModel === "sonnet") {
      rawModel = env.ANTHROPIC_DEFAULT_SONNET_MODEL_NAME || env.ANTHROPIC_DEFAULT_SONNET_MODEL || env.ANTHROPIC_MODEL || j?.model || "";
    } else if (!cliModel || cliModel === "default") {
      rawModel = env.ANTHROPIC_MODEL || j?.model || env.ANTHROPIC_DEFAULT_SONNET_MODEL_NAME || env.ANTHROPIC_DEFAULT_SONNET_MODEL || env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME || env.ANTHROPIC_DEFAULT_OPUS_MODEL || "";
    } else {
      rawModel = String(cfg.cliModel).trim();
    }
    // Strip Claude Code context-window modifier suffixes like "[1M]" / "[200k]" before direct API calls
    const cleanModel = String(rawModel || "").replace(/\[\d+[km]\]$/i, "").trim();
    if (!cleanModel) return null;

    return {
      kind: "anthropic",
      anthropicBaseUrl: base,
      anthropicApiKey: token,
      anthropicModel: cleanModel,
      anthropicVersion: "2023-06-01",
      label: `${cleanModel} (Claude配置直连)`
    };
  } catch {
    return null;
  }
}

export function formatCliFailureMessage(cli, code, stderr = "", stdout = "") {
  const rawErr = String(stderr || "").trim();
  const rawOut = String(stdout || "").trim();
  let detail = rawErr || rawOut;

  // Collapse repetitive Claude Code NODE_EXTRA_CA_CERTS self-named certificate warnings
  const certWarnRe = /Claude Code ignored the certificate with SHA-256 fingerprint[\s\S]*?(?:can break connections that work without it\.|CLAUDE_CODE_DISABLE_SELF_NAMED_CERT_DROP=1[^\n]*)/g;
  const certMatches = rawErr.match(certWarnRe) || [];
  let certCount = certMatches.length;
  const hasExtraCaMention = certCount > 0 || /NODE_EXTRA_CA_CERTS/i.test(rawErr);

  if (certCount > 0) {
    detail = rawErr.replace(certWarnRe, "").replace(/\n{3,}/g, "\n\n").trim();
    if (!detail && rawOut) detail = rawOut;
  } else if (hasExtraCaMention && rawErr.length > 600) {
    // Fallback filter if future Claude Code wording changes slightly
    const lines = rawErr.split(/\r?\n/);
    const kept = [];
    for (const ln of lines) {
      if (/NODE_EXTRA_CA_CERTS|ignored the certificate|CLAUDE_CODE_DISABLE_SELF_NAMED_CERT_DROP/i.test(ln)) {
        certCount += 1;
      } else if (ln.trim()) {
        kept.push(ln.trim());
      }
    }
    detail = kept.join("\n").trim() || rawOut;
  }

  // Deduplicate adjacent identical noise lines & cap length so UI modals stay clean
  if (detail) {
    const dedup = [];
    for (const ln of detail.split(/\r?\n/)) {
      const t = ln.trim();
      if (!t) continue;
      if (dedup[dedup.length - 1] !== t) dedup.push(t);
    }
    detail = dedup.join("\n");
    if (detail.length > 420) {
      detail = `${detail.slice(0, 220)}\n...（已折叠 ${detail.length - 400} 字符）...\n${detail.slice(-180)}`;
    }
  }

  const head = detail ? `${cli} 退出码 ${code}: ${detail}` : `${cli} 退出码 ${code}`;
  if (hasExtraCaMention) {
    const countLabel = certCount > 0 ? `${certCount} 张` : "若干";
    const hint = `检测到系统环境变量 NODE_EXTRA_CA_CERTS 中有 ${countLabel} 自签证书被 Claude Code 忽略（常见于代理/企业安全证书）。如非必需请清除 NODE_EXTRA_CA_CERTS 并重启终端；若确需受信任代理证书可设 CLAUDE_CODE_DISABLE_SELF_NAMED_CERT_DROP=1，或改用 OpenAI / Anthropic 兼容 API。`;
    return `${head}\n${hint}`;
  }
  return head;
}

function spawnSingleCliTurn(
  cfg,
  system,
  messages,
  {
    cli = "claude",
    mode = "fast",
    timeoutMs = 150000,
    onProgress = null,
    signal = null,
    handoffSignal = null,
    allowThinkingHandoff = true,
    forceLowEffort = false,
    useStreamJson = false,
    maxThinkingChars = null,
    maxThinkingMs = null
  } = {}
) {
  const combined = [
    `[SYSTEM]\n${system}`,
    ...messages.map(m => `[${m.role.toUpperCase()}]\n${m.content}`)
  ].join("\n\n");

  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(makeCancelledError()); return; }
    const resolvedBin = findLocalCliPath(cli) || cli;
    const needsWinShell = IS_WIN && !/\.(exe|com)$/i.test(resolvedBin);
    const spawnCmd = needsWinShell ? cli : resolvedBin;
    const useStdin = cli === "claude" || cli === "codex" || (cli === "gemini" && IS_WIN);
    const codexHttpProvider = cli === "codex" ? parseCodexHttpProvider(cfg.codexHttpProvider) : "";
    const safeModel = cfg.cliModel && cfg.cliModel !== "default" ? String(cfg.cliModel).trim() : "";
    const effort = (forceLowEffort || mode === "fast") ? "low" : "high";
    const args = cli === "claude"
      ? [
          "-p",
          ...(useStreamJson
            ? ["--output-format", "stream-json", "--verbose", "--include-partial-messages"]
            : ["--output-format", "text"]),
          "--tools", needsWinShell ? '""' : "",
          "--strict-mcp-config",
          "--no-session-persistence",
          "--disable-slash-commands",
          "--effort", effort,
          ...(safeModel ? ["--model", safeModel] : [])
        ]
      : (cli === "codex"
          ? [
              "exec",
              ...(codexHttpProvider
                ? ["-c", `model_providers.${codexHttpProvider}.supports_websockets=false`]
                : []),
              "-"
            ]
          : (useStdin ? ["-p", needsWinShell ? '""' : ""] : ["-p", combined]));

    asked(); // PixelPipeline
    const child = spawn(spawnCmd, args, {
      stdio: ["pipe", "pipe", "pipe"],
      shell: needsWinShell,
      windowsHide: true
    });

    let rawStdout = "";
    let lineBuf = "";
    let stderr = "";
    let content = "";
    let thinkingText = "";
    let pendingThinkingDelta = "";
    let pendingCodeDelta = "";
    let reasoningLen = 0;
    let thinkingStartMs = 0;
    let sawStreamDelta = false;
    let resultFallbackText = "";
    let settled = false;
    let lastEmitMs = 0;

    const killChild = () => {
      if (IS_WIN && child.pid) {
        // PixelPipeline: the shell only dies after the whole tree did; killed first, taskkill doesn't find the CLI below it any more and that goes on (and costs quota)
        const shell = () => { try { child.kill(); } catch {} };
        try { spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", shell).on("exit", shell); } catch { shell(); }
      } else {
        try { child.kill("SIGKILL"); } catch {}
      }
    };

    const flushCliProgress = (force = false) => {
      if (typeof onProgress !== "function") return;
      const now = Date.now();
      const pendingSize = pendingThinkingDelta.length + pendingCodeDelta.length;
      if (!force && now - lastEmitMs < 200 && pendingSize < 240) return;
      if (!pendingSize && !force) return;
      lastEmitMs = now;
      const tDelta = pendingThinkingDelta;
      const cDelta = pendingCodeDelta;
      pendingThinkingDelta = "";
      pendingCodeDelta = "";
      if (content.length > 0 || cDelta) {
        onProgress({
          stage: "streaming",
          chars: content.length,
          reasoningChars: reasoningLen,
          ...(tDelta ? { thinkingDelta: tDelta } : {}),
          ...(cDelta ? { codeDelta: cDelta } : {})
        });
      } else if (reasoningLen > 0 || tDelta) {
        onProgress({
          stage: "thinking",
          chars: reasoningLen,
          ...(tDelta ? { thinkingDelta: tDelta } : {})
        });
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
      handoffSignal?.removeEventListener?.("abort", onManualHandoff);
    };

    const triggerHandoff = reason => {
      if (settled) return;
      settled = true;
      flushCliProgress(true);
      cleanup();
      killChild();
      resolve({
        content: "",
        thinkingText,
        reasoningLen,
        finishReason: "thinking_handoff",
        handoffReason: reason
      });
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      flushCliProgress(true);
      cleanup();
      killChild();
      reject(makeCancelledError());
    };

    const onManualHandoff = () => {
      if (!allowThinkingHandoff || content.trim().length > 0) return;
      triggerHandoff("manual");
    };

    signal?.addEventListener?.("abort", onAbort, { once: true });
    if (allowThinkingHandoff && handoffSignal) {
      if (handoffSignal.aborted) {
        triggerHandoff("manual");
        return;
      }
      handoffSignal.addEventListener("abort", onManualHandoff, { once: true });
    }

    const timer = setTimeout(() => {
      if (settled) return;
      flushCliProgress(true);
      if (content.trim().length >= 160) {
        settled = true;
        cleanup();
        killChild();
        resolve({ content, thinkingText, reasoningLen, finishReason: "length", salvagedTimeout: true });
        return;
      }
      if (allowThinkingHandoff && thinkingText.trim().length >= 400) {
        triggerHandoff("timeout_salvage");
        return;
      }
      settled = true;
      cleanup();
      killChild();
      const zeroOutputHint =
        cli === "claude" && !content.trim() && !thinkingText.trim()
          ? "（当前走了 claude CLI 回退通道且无字节回传，请确认服务具备外网权限及 ~/.claude/settings.json 可读，或切换为 OpenAI / Anthropic 兼容 API）"
          : "";
      const message = `本机 ${cli} CLI 调用超时 (${Math.round(timeoutMs / 1000)}s)${zeroOutputHint}`;
      const codexStreamFailed = cli === "codex" && /stream disconnected|sampling_error=request timed out/i.test(stderr);
      const hint = codexHttpProvider
        ? "Codex 响应流已断开或正在重连。请检查当前 provider 的 HTTP/SSE 连接。"
        : "Codex 响应流已断开或正在重连。若使用自定义 provider，可在 AI 配置中填写其 ID，改用 HTTP/SSE 后重试。";
      const timeoutErr = new Error(codexStreamFailed ? `${message}。${hint}` : message);
      if (codexStreamFailed && !codexHttpProvider) timeoutErr.nonRetryable = true;
      reject(timeoutErr);
    }, timeoutMs);

    const parseStreamJsonLine = line => {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith("{")) return;
      let ev = null;
      try { ev = JSON.parse(trimmed); } catch { return; }

      if (ev?.type === "stream_event" && ev.event) {
        const se = ev.event;
        if (se.type === "content_block_delta") {
          const d = se.delta || {};
          if (d.type === "thinking_delta" && typeof d.thinking === "string" && d.thinking.length > 0) {
            sawStreamDelta = true;
            if (!thinkingStartMs) thinkingStartMs = Date.now();
            reasoningLen += d.thinking.length;
            thinkingText = appendThinkingCap(thinkingText, d.thinking);
            pendingThinkingDelta += d.thinking;
          } else if (d.type === "text_delta" && typeof d.text === "string" && d.text.length > 0) {
            sawStreamDelta = true;
            content += d.text;
            pendingCodeDelta += d.text;
          }
          flushCliProgress(false);
        } else if (se.type === "content_block_start" && se.content_block) {
          const cb = se.content_block;
          if (cb.type === "thinking" && typeof cb.thinking === "string" && cb.thinking.length > 0) {
            sawStreamDelta = true;
            if (!thinkingStartMs) thinkingStartMs = Date.now();
            reasoningLen += cb.thinking.length;
            thinkingText = appendThinkingCap(thinkingText, cb.thinking);
            pendingThinkingDelta += cb.thinking;
            flushCliProgress(false);
          } else if (cb.type === "text" && typeof cb.text === "string" && cb.text.length > 0) {
            sawStreamDelta = true;
            content += cb.text;
            pendingCodeDelta += cb.text;
            flushCliProgress(false);
          }
        }
      } else if (ev?.type === "assistant" && Array.isArray(ev.message?.content) && !sawStreamDelta) {
        const extracted = extractAnthropicTextBlocks(ev.message.content);
        if (extracted.thinkingText && extracted.thinkingText.length > thinkingText.length) {
          const diff = extracted.thinkingText.slice(thinkingText.length);
          if (!thinkingStartMs) thinkingStartMs = Date.now();
          thinkingText = appendThinkingCap(thinkingText, diff);
          reasoningLen += diff.length;
          pendingThinkingDelta += diff;
        }
        if (extracted.content && extracted.content.length > content.length) {
          const diff = extracted.content.slice(content.length);
          content += diff;
          pendingCodeDelta += diff;
        }
        flushCliProgress(false);
      } else if (ev?.type === "result" && typeof ev.result === "string" && ev.result.trim()) {
        resultFallbackText = ev.result;
      }

      if (
        allowThinkingHandoff &&
        shouldTriggerThinkingHandoff({
          mode,
          contentLen: content.length,
          reasoningLen,
          thinkingStartMs,
          nowMs: Date.now(),
          maxThinkingChars,
          maxThinkingMs
        })
      ) {
        triggerHandoff("auto_budget");
      }
    };

    child.stdout.on("data", d => {
      if (settled) return;
      const chunk = d.toString("utf8");
      if (useStreamJson) {
        lineBuf += chunk;
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? "";
        for (const ln of lines) {
          if (settled) break;
          parseStreamJsonLine(ln);
        }
      } else {
        rawStdout += chunk;
        content = rawStdout;
        pendingCodeDelta += chunk;
        flushCliProgress(false);
      }
    });
    child.stderr.on("data", d => { stderr += d.toString("utf8"); });
    child.on("error", err => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`启动 ${cli} 失败: ${err.message}`));
    });
    child.on("close", code => {
      if (settled) return;
      if (useStreamJson && lineBuf.trim()) parseStreamJsonLine(lineBuf);
      flushCliProgress(true);
      settled = true;
      cleanup();
      const out = (content || resultFallbackText || rawStdout).trim();
      if (code !== 0) {
        const err = new Error(formatCliFailureMessage(cli, code, stderr, out));
        err.cliStderr = stderr;
        reject(err);
      } else if (!out) {
        reject(new Error(`${cli} 返回为空（请确认服务具备网络权限且 ${cli} 已登录）`));
      } else {
        resolve({ content: out, thinkingText, reasoningLen, finishReason: "stop" });
      }
    });
    if (useStdin) {
      child.stdin.write(combined, "utf8");
      child.stdin.end();
    }
  });
}

async function callLocalCli(
  cfg,
  system,
  messages,
  {
    mode = "fast",
    maxTokensOverride = null,
    timeoutMs = 150000,
    idleTimeoutMs = null,
    maxNetTries = 3,
    allowContinue = true,
    onProgress,
    signal = null,
    handoffSignal = null,
    forceDisableThinking = false,
    isProbe = false,
    maxThinkingChars = null,
    maxThinkingMs = null,
    temperature = null
  } = {}
) {
  throwIfAborted(signal);
  const cli = cfg.cliTool || "claude";
  // Direct streaming HTTP channel when ~/.claude/settings.json points to a third-party Anthropic-compatible or DeepSeek endpoint
  if (cli === "claude") {
    const direct = readClaudeDirectChannel(cfg, mode);
    if (direct?.kind === "anthropic") {
      return await callAnthropicCompatible(direct, system, messages, {
        mode,
        maxTokensOverride: isProbe ? 64 : maxTokensOverride,
        timeoutMs,
        idleTimeoutMs,
        maxNetTries,
        allowContinue: isProbe ? false : allowContinue,
        onProgress,
        signal,
        handoffSignal,
        forceDisableThinking,
        maxThinkingChars,
        maxThinkingMs,
        temperature
      });
    }
    if (direct?.kind === "openai") {
      try {
        return await callOpenAiCompatible(direct, system, messages, {
          mode,
          maxTokensOverride: isProbe ? 64 : maxTokensOverride,
          timeoutMs,
          idleTimeoutMs,
          maxNetTries,
          allowContinue: isProbe ? false : allowContinue,
          onProgress,
          signal,
          handoffSignal,
          forceDisableThinking,
          maxThinkingChars,
          maxThinkingMs,
          temperature
        });
      } catch (err) {
        if (err?.code === "CANCELLED" || signal?.aborted) throw err;
        // If deep reasoner exhausts reasoning budget and returns empty content, gracefully fallback to deepseek-chat with deep prompt
        if (mode === "deep" && /额度|为空|截断/.test(err.message)) {
          return callOpenAiCompatible({ ...direct, model: "deepseek-chat" }, system, messages, {
            mode,
            maxTokensOverride: isProbe ? 64 : maxTokensOverride,
            timeoutMs,
            idleTimeoutMs,
            maxNetTries,
            allowContinue: isProbe ? false : allowContinue,
            onProgress,
            signal,
            forceDisableThinking: true,
            temperature
          });
        }
        throw err;
      }
    }
  }

  const useStreamJson = cli === "claude" && !isProbe;
  let turn;
  try {
    turn = await spawnSingleCliTurn(cfg, system, messages, {
      cli,
      mode,
      timeoutMs,
      onProgress,
      signal,
      handoffSignal: forceDisableThinking ? null : handoffSignal,
      allowThinkingHandoff: !forceDisableThinking && useStreamJson,
      forceLowEffort: forceDisableThinking,
      useStreamJson,
      maxThinkingChars,
      maxThinkingMs,
      temperature
    });
  } catch (err) {
    // Graceful fallback if an older claude CLI version lacks --include-partial-messages / stream-json
    if (useStreamJson && /unknown option|include-partial-messages|stream-json/i.test(String(err?.cliStderr || err?.message || ""))) {
      turn = await spawnSingleCliTurn(cfg, system, messages, {
        cli,
        mode,
        timeoutMs,
        onProgress,
        signal,
        allowThinkingHandoff: false,
        forceLowEffort: forceDisableThinking,
        useStreamJson: false
      });
    } else {
      throw err;
    }
  }

  if (turn.finishReason === "thinking_handoff") {
    onProgress?.({
      stage: "handoff",
      chars: turn.reasoningLen || turn.thinkingText?.length || 0,
      handoffReason: turn.handoffReason || "auto_budget"
    });
    const workingMsgs = [...messages];
    const handoffText = buildThinkingHandoffMessage(turn.thinkingText);
    const lastMsg = workingMsgs[workingMsgs.length - 1];
    if (lastMsg?.role === "user") {
      workingMsgs[workingMsgs.length - 1] = { role: "user", content: `${lastMsg.content}\n\n${handoffText}` };
    } else {
      workingMsgs.push({ role: "user", content: handoffText });
    }
    const followUp = await spawnSingleCliTurn(cfg, system, workingMsgs, {
      cli,
      mode: "fast",
      timeoutMs,
      onProgress,
      signal,
      allowThinkingHandoff: false,
      forceLowEffort: true,
      useStreamJson
    });
    return followUp.content;
  }

  return turn.content;
}

export async function invokeModel(cfg, system, messages, opts = {}) { // PixelPipeline: export（pp-motion.mjs 用同一个 AI 通道）
  if (cfg.provider === "cli") return callLocalCli(cfg, system, messages, opts);
  if (cfg.provider === "anthropic") return callAnthropicCompatible(cfg, system, messages, opts);
  return callOpenAiCompatible(cfg, system, messages, opts);
}

/**
 * Live end-to-end connectivity probe for CLI / OpenAI-compatible / Anthropic-compatible channels.
 * Accepts unsaved form drafts (falls back to saved API key when key input is omitted or masked).
 */
export async function testAiConnection(draftPatch = {}) {
  const saved = readAiConfig();
  const cleanDraft = { ...(draftPatch || {}) };
  if (!cleanDraft.apiKey || cleanDraft.apiKey === "••••••••") delete cleanDraft.apiKey;
  if (!cleanDraft.anthropicApiKey || cleanDraft.anthropicApiKey === "••••••••") delete cleanDraft.anthropicApiKey;

  const cfg = {
    ...saved,
    ...cleanDraft,
    provider: ["cli", "openai", "anthropic"].includes(cleanDraft.provider) ? cleanDraft.provider : saved.provider
  };

  const t0 = Date.now();
  const probeSystem = "You are a connectivity probe. Reply with OK only.";
  const probeMessages = [{ role: "user", content: "Ping. Reply OK." }];

  try {
    if (cfg.provider === "openai") {
      const endpoint = cfg.openaiApi === "responses" ? normalizeResponsesUrl(cfg.baseUrl) : normalizeChatCompletionsUrl(cfg.baseUrl);
      const turn = await singleOpenAiChatTurn(cfg, probeSystem, probeMessages, {
        mode: "fast",
        maxTokensOverride: 64,
        timeoutMs: 25000,
        maxNetTries: 1
      });
      const reply = (turn.content || "").trim().slice(0, 80) || "(已连接)";
      return {
        ok: true,
        provider: "openai",
        model: cfg.model,
        openaiApi: normalizeOpenAiApi(cfg.openaiApi),
        endpoint,
        latencyMs: Date.now() - t0,
        reply
      };
    }

    if (cfg.provider === "anthropic") {
      const endpoint = normalizeAnthropicMessagesUrl(cfg.anthropicBaseUrl);
      const turn = await singleAnthropicTurn(cfg, probeSystem, probeMessages, {
        mode: "fast",
        maxTokensOverride: 64,
        timeoutMs: 25000,
        maxNetTries: 1
      });
      const reply = (turn.content || "").trim().slice(0, 80) || "(已连接)";
      return {
        ok: true,
        provider: "anthropic",
        model: turn.model || cfg.anthropicModel,
        endpoint,
        latencyMs: Date.now() - t0,
        reply
      };
    }

    // Local CLI probe
    const cliTool = cfg.cliTool || "claude";
    const directClaude = cliTool === "claude" ? readClaudeDirectChannel(cfg, "fast") : null;
    if (directClaude?.kind === "anthropic") {
      const endpoint = normalizeAnthropicMessagesUrl(directClaude.anthropicBaseUrl);
      const turn = await singleAnthropicTurn(directClaude, probeSystem, probeMessages, {
        mode: "fast",
        maxTokensOverride: 64,
        timeoutMs: 25000,
        maxNetTries: 1
      });
      return {
        ok: true,
        provider: "cli",
        cliTool,
        model: directClaude.label,
        endpoint,
        latencyMs: Date.now() - t0,
        reply: (turn.content || "").trim().slice(0, 80) || "OK"
      };
    }
    if (directClaude?.kind === "openai") {
      const endpoint = normalizeChatCompletionsUrl(directClaude.baseUrl);
      const turn = await singleOpenAiChatTurn(directClaude, probeSystem, probeMessages, {
        mode: "fast",
        maxTokensOverride: 64,
        timeoutMs: 25000,
        maxNetTries: 1
      });
      return {
        ok: true,
        provider: "cli",
        cliTool,
        model: directClaude.label,
        endpoint,
        latencyMs: Date.now() - t0,
        reply: (turn.content || "").trim().slice(0, 80) || "OK"
      };
    }
    const cliPath = findLocalCliPath(cliTool);
    if (!cliPath) {
      return {
        ok: false,
        provider: "cli",
        cliTool,
        latencyMs: Date.now() - t0,
        error: `未在本机检测到 ${cliTool}，可先安装（npm run setup -- --install-cli=${cliTool}）或切换为 OpenAI / Anthropic API`
      };
    }
    const out = await callLocalCli(cfg, probeSystem, probeMessages, { mode: "fast", timeoutMs: 35000, isProbe: true });
    return {
      ok: true,
      provider: "cli",
      cliTool,
      cliPath,
      model: cliTool === "codex" ? "default" : (cfg.cliModel || "sonnet"),
      endpoint: cliPath,
      latencyMs: Date.now() - t0,
      reply: String(out || "").trim().slice(0, 80) || "OK"
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.provider === "anthropic" ? cfg.anthropicModel : (cfg.provider === "openai" ? cfg.model : cfg.cliTool),
      endpoint: cfg.provider === "anthropic"
        ? normalizeAnthropicMessagesUrl(cfg.anthropicBaseUrl)
        : (cfg.provider === "openai" ? (cfg.openaiApi === "responses" ? normalizeResponsesUrl(cfg.baseUrl) : normalizeChatCompletionsUrl(cfg.baseUrl)) : (findLocalCliPath(cfg.cliTool || "claude") || cfg.cliTool)),
      latencyMs: Date.now() - t0,
      error: err?.message || String(err)
    };
  }
}

async function locateEditSections(cfg, sections, userPrompt, { customAudio = false, signal = null } = {}) {
  throwIfAborted(signal);
  const outline = formatOutline(sections);
  const validIds = new Set(sections.map(s => s.id));
  const sys = `You are a code locator for a pixel VFX JS module.
Given the file's structural outline and the user's edit request, select ONLY the minimal section IDs that need to be read/modified.
Return ONLY valid JSON:
{"sectionIds":["id1","id2"],"needAudio":false}
Rules:
- Pick 1 to 5 section IDs from the outline that directly relate to the request.
- NEVER select audioFx sections unless the user mentions sound/audio OR customAudio is requested.
- If the request changes a visual element drawn by a helper function (e.g. fn:drawArray) AND its call site in draw(), include both.`;
  const usr = `customAudio=${customAudio}\nUser edit request: ${userPrompt}\n\nFile outline:\n${outline}`;
  try {
    const raw = await invokeModel(cfg, sys, [{ role: "user", content: usr }], { mode: "fast", maxTokensOverride: 2048, allowContinue: false, signal });
    const parsed = JSON.parse(extractCodeBlock(raw));
    const picked = (Array.isArray(parsed?.sectionIds) ? parsed.sectionIds : []).filter(id => validIds.has(id));
    if (picked.length) {
      return { sectionIds: picked.slice(0, 6), needAudio: Boolean(parsed?.needAudio) || customAudio };
    }
  } catch (err) {
    if (err?.code === "CANCELLED" || signal?.aborted) throw err;
  }
  // Safe fallback: pick all non-audioFx sections if visual, or audioFx if customAudio
  const fallback = sections
    .filter(s => (customAudio ? true : s.kind !== "audioFx"))
    .slice(0, 6)
    .map(s => s.id);
  return { sectionIds: fallback, needAudio: customAudio };
}

export function activeModelLabel(cfg, mode = "fast") {
  if (cfg.provider === "cli") {
    const cli = cfg.cliTool || "claude";
    if (cli === "claude") {
      const direct = readClaudeDirectChannel(cfg, mode);
      if (direct?.label) return direct.label;
    }
    return `${cli} CLI`;
  }
  if (cfg.provider === "anthropic") return cfg.anthropicModel || "Anthropic";
  return cfg.model || "OpenAI";
}

function makeProgressEmitter(onProgress, cfg, mode, runTrace = null) {
  const model = activeModelLabel(cfg, mode);
  const modeTag = mode === "deep" ? "深度" : "快速";
  return ev => {
    if (runTrace) {
      if (typeof ev.thinkingDelta === "string" && ev.thinkingDelta.length > 0) {
        runTrace.thinkingText = appendThinkingCap(runTrace.thinkingText, ev.thinkingDelta, 16000);
      }
      if (typeof ev.codeDelta === "string" && ev.codeDelta.length > 0) {
        runTrace.partialCode = appendThinkingCap(runTrace.partialCode, ev.codeDelta, 28000);
      }
    }
    if (typeof onProgress !== "function") return;
    let text = ev.text || "";
    if (!text) {
      if (ev.stage === "locate") text = `[${modeTag}] 正在索引并定位待修改代码区块 (${model})...`;
      else if (ev.stage === "llm_wait") {
        const tryStr = ev.attempt > 1 ? ` · 第 ${ev.attempt}/3 次` : "";
        text = `[${modeTag}] 等待 ${model} 响应${tryStr}...`;
      } else if (ev.stage === "thinking") {
        text = `[${modeTag}] ${model} 思考中 (${ev.chars} 字符)...`;
      } else if (ev.stage === "handoff") {
        if (ev.handoffReason === "manual") {
          text = `[${modeTag}] 已手动结束思考 (${ev.chars || 0} 字符)，正在直接生成代码...`;
        } else if (ev.handoffReason === "resume") {
          text = `[${modeTag}] 已载入已有思考方案 (${ev.chars || 0} 字符)，跳过思考直接生成代码...`;
        } else if (ev.handoffReason === "timeout_salvage") {
          text = `[${modeTag}] 思考耗时较长，已保留方案 (${ev.chars || 0} 字符) 并切入代码生成...`;
        } else {
          text = `[${modeTag}] 已保留思考方案 (${ev.chars || 0} 字符)，正在直接生成代码...`;
        }
      } else if (ev.stage === "streaming") {
        text = `[${modeTag}] 正在接收代码 (${ev.chars} 字符)...`;
      } else if (ev.stage === "continue") {
        text = `[${modeTag}] 输出触达上限，自动续写 (第 ${ev.round} 轮)...`;
      } else if (ev.stage === "safety") {
        text = `[${modeTag}] 正在静态安全检查...`;
      } else if (ev.stage === "sandbox") {
        text = `[${modeTag}] 正在沙箱实跑 5 帧验收...`;
      } else if (ev.stage === "retry") {
        text = `[${modeTag}] 第 ${ev.attempt} 次未通过 (${String(ev.reason || "").slice(0, 36)})，自动重试...`;
      }
    }
    try { onProgress({ ...ev, model, text }); } catch {}
  };
}

async function runSurgicalEdit({
  cfg,
  kind,
  uniqueId,
  existingCode,
  prompt,
  mode = "fast",
  customAudio = false,
  sketchContext = null,
  parentContract = null,
  editRole = null,
  resumeThinking = "",
  resumeCode = "",
  onProgress = null,
  signal = null,
  handoffSignal = null
}) {
  const initialThinking = String(resumeThinking || "").trim();
  const runTrace = {
    thinkingText: initialThinking,
    partialCode: String(resumeCode || "").trim(),
    model: activeModelLabel(cfg, mode),
    mode,
    targetKind: kind
  };
  const buildResumeDraft = () => (
    runTrace.thinkingText.trim()
      ? {
          thinkingText: runTrace.thinkingText.trim(),
          partialCode: runTrace.partialCode.trim(),
          model: runTrace.model,
          mode,
          targetKind: kind,
          prompt
        }
      : null
  );
  if (signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
  const tStart = Date.now();
  let llmMs = 0;
  let sandboxMs = 0;
  const emit = makeProgressEmitter(onProgress, cfg, mode, runTrace);
  const sections = indexModuleSections(existingCode);
  const lineCount = existingCode.split(/\r?\n/).length;

  let selectedIds = sections.map(s => s.id);
  let needAudio = customAudio;
  let focusedSource = existingCode;

  if (lineCount > 160 && sections.length > 3) {
    emit({ stage: "locate" });
    try {
      const loc = await locateEditSections(cfg, sections, prompt, { customAudio, signal });
      selectedIds = loc.sectionIds;
      needAudio = loc.needAudio || selectedIds.some(id => id.startsWith("audioFx"));
    } catch (err) {
      if (err?.code === "CANCELLED" || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
    }
    // If customAudio is requested on a file that doesn't have audioFx yet, include the tail of export default
    if (customAudio && !sections.some(s => s.kind === "audioFx")) {
      const lastSec = sections[sections.length - 1];
      if (lastSec && !selectedIds.includes(lastSec.id)) selectedIds.push(lastSec.id);
    }
    focusedSource = extractFocusedContext(existingCode, sections, selectedIds);
  } else {
    needAudio = customAudio || /音效|声音|audio/i.test(prompt);
  }

  const compactApi = `IndexSurface API (128x128 white-box lv 0..6, 1=dark rim/core, 2..4=volume, 5..6=hot):
- surf.put(x,y,lv,fx,fy), surf.putBehind(x,y,lv), surf.disk(cx,cy,r,lv,fx,fy), surf.line(x0,y0,x1,y1,lv)
- surf.poly(pts, lvOrFn, fx, fy): scanline polygon fill
- surf.quadRibbon(p0,p1,p2, w0,w1,w2, lvEdge,lvMid,lvCore, fx,fy): dense gap-free Bezier ribbon
- surf.ring(cx,cy,rx,ry, width, lvCore,lvMid,lvEdge, wobbleFn): dense gap-free elliptical shockwave ring
- surf.glint(cx,cy,ax,ay), surf.addLight(x,y,r,amount), surf.addDarkRim(minLv=2) (call at END of draw)
Math: clamp, lerp, smoothstep(t or a,b,x), easeOutCubic, easeInOutCubic, fbm2, hash2, mulberry32. NEVER use Math.random().`;

  const audioNote = needAudio
    ? `\nAUDIO DSP RULES (when editing/adding audioFx(L, R, ctx)):
- L, R are Float32Array(Math.floor(ctx.sr * ctx.durationSec)); ctx = { sr:44100, durationSec, impacts:[{t,strength,pan}], peakSec, env, seed, rng, params }.
- No raw white-noise hiss (use smoothed pink/brown noise or modal sine clusters), align bursts to ctx.impacts/ctx.peakSec, deterministic ctx.rng(), peak ~0.3..0.85, zero NaN.`
    : "";

  const editCtx = compileGenerationContext({
    prompt,
    targetKind: kind,
    budget: 1500,
    parentContract,
    editAsset: { kind, id: uniqueId, role: editRole },
    cardStore: defaultCardStore
  });
  if (editCtx.matchedCards.length) {
    const labels = editCtx.matchedCards.map(c => `@${c.name}[${c.level}]`).join("、");
    emit({ stage: "context", text: `局部修改已挂载参考卡：${labels}` });
  }
  const matchedContractPart = parentContract && editRole
    ? (parentContract.parts || []).find(p => p.role === editRole) || null
    : null;

  const isDeepEdit = mode === "deep";
  const deepNote = isDeepEdit
    ? "\nDEEP MODE: 先在 <thinking>...</thinking> 标签内简要分析修改思路（100-220字，确保与周围部件时空对齐、使用 surf.poly/quadRibbon/ring/glint），再在标签外输出 <<<SEARCH ... === ... >>> 补丁块。"
    : "";

  const system = `You are an elite pixel-art game VFX engineer performing a SURGICAL EDIT on an existing ES Module plugin (id="${uniqueId}", kind="${kind}").
${compactApi}${audioNote}${deepNote}

OUTPUT FORMAT (CRITICAL):
- Output ONLY one or more SEARCH/REPLACE patch blocks in this exact format (NO full-file rewrite, NO explanation text outside optional <thinking> in deep mode):
<<<SEARCH
exact lines from the existing file to replace
===
replacement lines
>>>
- Every SEARCH block MUST match verbatim lines present in the provided code excerpt (including indentation).
- Do NOT include omitted placeholder comments (\`// ... [L... omitted] ...\`) inside SEARCH or REPLACE.
- When adding any new helper function or logical phase, label it with a 1-line \`// @section <id> | <简略中文描述>\` anchor so future edits stay easy to locate.
- Keep id strictly equal to "${uniqueId}". Only import from "/sdk/core/{math,bezier,timeline,ribbon,index-surface}.js".`;

  const sketchRef = formatSketchBlueprint(sketchContext);
  const baseEditContent = [
    editCtx.contextPrompt,
    `以下是已精准定位的相关代码片段（总计 ${lineCount} 行，无关段落已折叠保留原样）：\n\`\`\`js\n${focusedSource}\n\`\`\``,
    sketchRef ? `当前画板多曲线参考蓝图：\n${sketchRef}` : "",
    `用户修改意见：${prompt}\n请输出精准的 <<<SEARCH ... === ... >>> 补丁块完成修改。`
  ].filter(Boolean).join("\n\n");
  const messages = [{
    role: "user",
    content: initialThinking ? `${baseEditContent}\n\n${buildThinkingHandoffMessage(initialThinking)}` : baseEditContent
  }];
  if (initialThinking) {
    emit({ stage: "handoff", chars: initialThinking.length, handoffReason: "resume" });
  }

  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
    let raw = "";
    const tLlm = Date.now();
    emit({ stage: "llm_wait", attempt });
    const disableThink = resolveModeThinkingFlag(mode, { initialThinking, attempt });
    const editBridge = createDeepThinkingStreamBridge(ev => emit({ ...ev, attempt }), !disableThink);
    try {
      raw = await invokeModel(cfg, system, messages, {
        mode,
        onProgress: editBridge,
        signal,
        handoffSignal: initialThinking ? null : handoffSignal,
        forceDisableThinking: disableThink
      });
      llmMs += Date.now() - tLlm;
    } catch (err) {
      llmMs += Date.now() - tLlm;
      if (err?.code === "CANCELLED" || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
      if (err?.nonRetryable) return { ok: false, error: err.message, resumeDraft: buildResumeDraft() };
      lastError = err?.message || String(err);
      if (attempt < 3) {
        emit({ stage: "retry", attempt, reason: lastError });
        if (err?.code === "REASONING_EXHAUSTED" || err?.code === "TRUNCATED") {
          messages.splice(1);
          messages.push({
            role: "user",
            content: "Previous attempt hit token limit. Keep internal thinking ultra-brief (<200 words) and output ONLY minimal, compact <<<SEARCH ... === ... >>> patch blocks."
          });
        }
        continue;
      }
      return { ok: false, error: lastError, resumeDraft: buildResumeDraft() };
    }
    const patchRes = parseAndApplyPatches(existingCode, String(raw || "").replace(/<thinking>[\s\S]*?<\/thinking>/gi, ""));
    if (!patchRes.ok) {
      lastError = `Patch apply failed: ${patchRes.error}`;
      emit({ stage: "retry", attempt, reason: "补丁定位未命中" });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease copy the exact lines from the provided excerpt into <<<SEARCH and output ONLY valid <<<SEARCH ... === ... >>> blocks.` });
      continue;
    }

    emit({ stage: "safety", attempt });
    const normalized = normalizeImportsToSdkWeb(patchRes.code);
    const safety = staticSafetyCheck(normalized);
    if (!safety.ok) {
      lastError = `Static safety check failed: ${safety.issues.join("; ")}`;
      emit({ stage: "retry", attempt, reason: safety.issues[0] || "安全校验未通过" });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease output corrected <<<SEARCH ... === ... >>> patch blocks.` });
      continue;
    }

    emit({ stage: "sandbox", attempt });
    const tSb = Date.now();
    const sandbox = await runSandboxTest(
      normalized,
      kind,
      2500,
      customAudio,
      signal,
      matchedContractPart
        ? {
            peakU: matchedContractPart.peakU,
            isSubPart: true,
            role: matchedContractPart.role,
            spatial: matchedContractPart.spatial || null
          }
        : null
    );
    sandboxMs += Date.now() - tSb;
    if (sandbox.cancelled || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
    if (!sandbox.ok) {
      lastError = `Sandbox render test failed: ${sandbox.error}`;
      emit({ stage: "retry", attempt, reason: sandbox.error });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease fix the bug and output ONLY corrected <<<SEARCH ... === ... >>> patch blocks (against the ORIGINAL excerpt provided above).` });
      continue;
    }

    // Passed all gates -> save backup snapshot + overwrite file + update manifest
    saveBackupSnapshot(kind, uniqueId, existingCode);
    const kindDir = path.join(GENERATED_DIR, kind);
    fs.mkdirSync(kindDir, { recursive: true });
    fs.writeFileSync(path.join(kindDir, `${uniqueId}.js`), normalized, "utf8");

    const manifest = readGeneratedManifest();
    const prevEntry = manifest.assets.find(a => a.kind === kind && a.id === uniqueId);
    const sketchData = sketchContext?.rawSketch || prevEntry?.sketchData || null;
    const entry = {
      kind,
      id: uniqueId,
      name: sandbox.meta.name,
      description: sandbox.meta.description || prompt.slice(0, 48),
      prompt,
      mode,
      hasBackup: true,
      ...(sketchData ? { sketchData } : {}),
      url: `/api/generated/module?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(uniqueId)}&v=${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    manifest.assets = [entry, ...manifest.assets.filter(a => !(a.kind === kind && a.id === uniqueId))];
    writeGeneratedManifest(manifest);

    return {
      ok: true,
      isJson: false,
      edited: true,
      surgical: true,
      locatedSections: selectedIds,
      appliedPatches: patchRes.appliedCount,
      hasBackup: true,
      mode,
      targetKind: kind,
      entry,
      meta: sandbox.meta,
      attempts: attempt,
      timing: { totalMs: Date.now() - tStart, llmMs, sandboxMs }
    };
  }

  return { ok: false, error: lastError || "Surgical edit failed after 3 attempts", resumeDraft: buildResumeDraft() };
}

/**
 * Full Text-to-VFX pipeline (create new or AI-edit existing asset) with fast/deep mode & curve blueprints.
 */
export function createDeepThinkingStreamBridge(emit, isDeepMode) {
  let inTag = false;
  let tagEnded = false;
  let pendingBuf = "";
  let totalThinkChars = 0;

  return ev => {
    if (!isDeepMode) {
      if (ev.thinkingDelta) return;
      emit(ev);
      return;
    }

    if (typeof ev.thinkingDelta === "string" && ev.thinkingDelta.length > 0) {
      totalThinkChars += ev.thinkingDelta.length;
      emit({ ...ev, stage: "thinking", chars: ev.chars || totalThinkChars });
      return;
    }

    if (typeof ev.codeDelta === "string" && ev.codeDelta.length > 0 && !tagEnded) {
      pendingBuf += ev.codeDelta;
      // Parse inline <thinking>...</thinking> for standard chat models (e.g. deepseek-chat / gpt-4o)
      if (!inTag) {
        const openIdx = pendingBuf.indexOf("<thinking>");
        if (openIdx >= 0) {
          inTag = true;
          pendingBuf = pendingBuf.slice(openIdx + "<thinking>".length);
        } else if (pendingBuf.length > 32 && !"<thinking>".startsWith(pendingBuf.trim())) {
          // Model skipped <thinking> tag -> flush directly as code
          tagEnded = true;
          const flush = pendingBuf;
          pendingBuf = "";
          emit({ ...ev, codeDelta: flush });
          return;
        } else {
          return;
        }
      }

      if (inTag) {
        const closeIdx = pendingBuf.indexOf("</thinking>");
        if (closeIdx >= 0) {
          const thinkChunk = pendingBuf.slice(0, closeIdx);
          const restCode = pendingBuf.slice(closeIdx + "</thinking>".length);
          pendingBuf = "";
          inTag = false;
          tagEnded = true;
          if (thinkChunk) {
            totalThinkChars += thinkChunk.length;
            emit({ ...ev, stage: "thinking", thinkingDelta: thinkChunk, codeDelta: "", chars: totalThinkChars });
          }
          if (restCode.trim()) {
            emit({ ...ev, stage: "streaming", codeDelta: restCode, thinkingDelta: "" });
          }
          return;
        }
        // Hold last 12 chars in case </thinking> is split across chunks
        if (pendingBuf.length > 14) {
          const safeChunk = pendingBuf.slice(0, pendingBuf.length - 12);
          pendingBuf = pendingBuf.slice(pendingBuf.length - 12);
          totalThinkChars += safeChunk.length;
          emit({ ...ev, stage: "thinking", thinkingDelta: safeChunk, codeDelta: "", chars: totalThinkChars });
        }
        return;
      }
    }

    emit(ev);
  };
}

export function resolveModeThinkingFlag(mode = "fast", { initialThinking = "", attempt = 1, forceDisable = false } = {}) {
  if (mode !== "deep") return true;
  return Boolean(forceDisable || initialThinking || attempt > 1);
}

function saveVerifiedGeneratedAsset({
  resolvedKind,
  assetId,
  normalized,
  meta,
  prompt,
  mode,
  sketchContext = null,
  prevSourceForBackup = "",
  isEdit = false,
  stageSize = null
}) {
  // PixelPipeline: the one place where a module is written. Names come from an AI's plan (the role of a part) or from a request: plain ones only, and never over something without keeping it
  if (!PLAIN_NAME.test(resolvedKind || "") || !PLAIN_NAME.test(assetId || "")) throw Object.assign(new Error("素材的名字不对"), { status: 400 });
  const ppOld = isEdit ? null : getGeneratedModuleSource(resolvedKind, assetId);
  if (ppOld && ppOld !== normalized) saveBackupSnapshot(resolvedKind, assetId, ppOld);
  const kindDir = path.join(GENERATED_DIR, resolvedKind);
  fs.mkdirSync(kindDir, { recursive: true });
  if (isEdit && prevSourceForBackup) {
    saveBackupSnapshot(resolvedKind, assetId, prevSourceForBackup);
  }
  const outPath = path.join(kindDir, `${assetId}.js`);
  fs.writeFileSync(outPath, normalized, "utf8");

  const manifest = readGeneratedManifest();
  const prevEntry = manifest.assets.find(a => a.kind === resolvedKind && a.id === assetId);
  const sketchData = sketchContext?.rawSketch || prevEntry?.sketchData || null;
  const sw = Math.max(32, Math.min(512, Math.round(Number(stageSize?.width) || Number(prevEntry?.stageWidth) || 128)));
  const sh = Math.max(32, Math.min(512, Math.round(Number(stageSize?.height) || Number(prevEntry?.stageHeight) || 128)));
  const entry = {
    kind: resolvedKind,
    id: assetId,
    name: meta?.name || prompt?.slice(0, 24) || assetId,
    description: meta?.description || (prompt || "").slice(0, 48),
    prompt,
    mode,
    hasBackup: hasBackupSnapshot(resolvedKind, assetId),
    ...(resolvedKind === "body" && (sw !== 128 || sh !== 128) ? { stageWidth: sw, stageHeight: sh } : {}),
    ...(sketchData ? { sketchData } : {}),
    url: `/api/generated/module?kind=${encodeURIComponent(resolvedKind)}&id=${encodeURIComponent(assetId)}&v=${Date.now()}`,
    createdAt: new Date().toISOString()
  };
  manifest.assets = [entry, ...manifest.assets.filter(a => !(a.kind === resolvedKind && a.id === assetId))];
  writeGeneratedManifest(manifest);
  return entry;
}

export async function splitGeneratedBodyAsset({
  assetId,
  baseName = "",
  sourceOverride = "",
  customAudio = false
}) {
  const src = sourceOverride || getGeneratedModuleSource("body", assetId);
  if (!src) {
    throw Object.assign(new Error(`找不到待拆分的生成资产源码 (body/${assetId})`), { status: 404 });
  }
  const { groupId, parts } = splitBodySourceIntoParts({
    source: src,
    baseId: assetId,
    baseName: baseName || assetId
  });
  const savedParts = [];
  for (const p of parts) {
    const normalized = normalizeImportsToSdkWeb(p.code);
    const safety = staticSafetyCheck(normalized);
    if (!safety.ok) {
      throw new Error(`拆件 ${p.name} 安全检查失败: ${safety.issues.join("; ")}`);
    }
    const sandbox = await runSandboxTest(normalized, "body", 2500, customAudio);
    if (!sandbox.ok) {
      throw new Error(`拆件 ${p.name} 沙盒校验失败: ${sandbox.error}`);
    }
    const entry = saveVerifiedGeneratedAsset({
      resolvedKind: "body",
      assetId: p.id,
      normalized,
      meta: { ...sandbox.meta, id: p.id, name: p.name },
      prompt: `拆分部件: ${p.name}`,
      mode: "split"
    });
    savedParts.push({
      role: p.role,
      name: p.name,
      transform: p.transform,
      entry,
      meta: sandbox.meta
    });
  }
  return { ok: true, groupId, parts: savedParts };
}

function findMissingRequiredHelper(code, boundCardMeta, partInfo) {
  if (!boundCardMeta?.helpers?.length || !partInfo) return null;
  const roleKey = `${partInfo.role || ""} ${partInfo.name || ""}`.toLowerCase();
  for (const h of boundCardMeta.helpers) {
    const hLow = h.toLowerCase();
    const relevant =
      (hLow.includes("sword") && /sword|blade|剑/.test(roleKey) && !/impact|ripple|地环|波纹/.test(roleKey)) ||
      (hLow.includes("fist") && /fist|punch|拳/.test(roleKey)) ||
      (hLow.includes("bolt") && /bolt|lightning|arc|雷|电/.test(roleKey) && !/ripple|波纹/.test(roleKey));
    if (relevant && !new RegExp(`\\b${h}\\b`).test(code)) {
      return h;
    }
  }
  return null;
}

async function generatePartCodeWithRetries({
  cfg,
  resolvedKind,
  uniqueId,
  systemPrompt,
  userPrompt,
  prompt,
  mode,
  customAudio,
  sketchContext,
  initialThinking = "",
  emit,
  signal,
  handoffSignal,
  partInfo = null,
  boundCardMeta = null,
  fidelityProfile = null,
  stageSize = null
}) {
  const messages = [{
    role: "user",
    content: initialThinking ? `${userPrompt}\n\n${buildThinkingHandoffMessage(initialThinking)}` : userPrompt
  }];
  let lastError = "";
  let llmMs = 0;
  let sandboxMs = 0;

  for (let attempt = 1; attempt <= 3; attempt++) {
    if (signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成" };
    let raw = "";
    const tLlm = Date.now();
    let partChars = 0;
    const emitPartStatus = (status, extra = {}) => {
      if (!partInfo) return;
      emit({
        type: "part_status",
        stage: `part_${status}`,
        status,
        attempt,
        partId: partInfo.role,
        partName: partInfo.name,
        zOrder: partInfo.zOrder,
        frameStart: partInfo.frameStart,
        peakFrame: partInfo.peakFrame,
        frameEnd: partInfo.frameEnd,
        chars: partChars,
        ...extra
      });
    };
    emitPartStatus("running");
    emit({
      stage: "llm_wait",
      attempt,
      partId: partInfo?.role,
      partName: partInfo?.name,
      text: partInfo ? `并发生成子部件 [${partInfo.name}] (第 ${attempt} 轮)...` : undefined
    });
    try {
      raw = await invokeModel(cfg, systemPrompt, messages, {
        mode,
        maxTokensOverride: mode === "deep" ? 12288 : 6144,
        temperature: fidelityProfile?.temperature ?? null,
        onProgress: ev => {
          if (typeof ev?.codeDelta === "string") partChars += ev.codeDelta.length;
          else if (typeof ev?.chars === "number") partChars = Math.max(partChars, ev.chars);
          emitPartStatus("running");
          emit({ ...ev, attempt, partId: partInfo?.role, partName: partInfo?.name });
        },
        signal,
        handoffSignal: initialThinking ? null : handoffSignal,
        forceDisableThinking: true
      });
      llmMs += Date.now() - tLlm;
    } catch (err) {
      llmMs += Date.now() - tLlm;
      if (err?.code === "CANCELLED" || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成" };
      if (err?.nonRetryable) {
        emitPartStatus("error", { reason: err.message });
        return { ok: false, error: err.message };
      }
      lastError = err?.message || String(err);
      if (attempt < 3) {
        emitPartStatus("retry", { reason: lastError });
        emit({ stage: "retry", attempt, reason: lastError, partId: partInfo?.role, partName: partInfo?.name });
        continue;
      }
      emitPartStatus("error", { reason: lastError });
      return { ok: false, error: lastError };
    }

    const extracted = normalizeImportsToSdkWeb(extractCodeBlock(raw));
    const safety = staticSafetyCheck(extracted);
    if (!safety.ok) {
      lastError = `Static safety check failed: ${safety.issues.join("; ")}`;
      emitPartStatus("retry", { reason: safety.issues[0] || "安全检查未通过" });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease fix and output ONLY the corrected \`\`\`js code block.` });
      continue;
    }

    // Reference-card fidelity check governed by slider tier (strict: attempts 1-2, balanced: attempt 1, creative: skipped)
    const maxHelperGateAttempt = fidelityProfile ? fidelityProfile.enforceHelperGate : 1;
    if (attempt <= maxHelperGateAttempt && resolvedKind === "body" && boundCardMeta) {
      const missingHelper = findMissingRequiredHelper(extracted, boundCardMeta, partInfo);
      if (missingHelper) {
        lastError = `REFERENCE_DRIFT: 当前部件已绑定参考卡「${boundCardMeta.name}」（相关性 ${fidelityProfile?.value ?? 70}%），但未复用其核心绘制函数 \`${missingHelper}\`。请直接移植或导入并调用 \`${missingHelper}\`（保留其精确朝向、比例与结构），结合契约坐标与用户主题完成绘制！`;
        emitPartStatus("retry", { reason: `对齐参考卡原语 ${missingHelper}` });
        messages.splice(1);
        messages.push({ role: "assistant", content: raw });
        messages.push({ role: "user", content: `${lastError}\n请修正并仅输出完整的 \`\`\`js 代码块。` });
        continue;
      }
    }

    emitPartStatus("sandbox");
    const tSb = Date.now();
    const isNonSpanSpatialRetry = Boolean(
      partInfo?.spatial &&
      partInfo.spatial.mode !== "span" &&
      attempt === 3 &&
      /SPATIAL_MISMATCH\((?:point|plane)\)/i.test(lastError)
    );
    const stageW = Math.max(32, Math.min(512, Math.round(Number(stageSize?.width) || 128)));
    const stageH = Math.max(32, Math.min(512, Math.round(Number(stageSize?.height) || 128)));
    const contractCheck = partInfo
      ? {
          peakU: partInfo.peakU,
          isSubPart: true,
          role: partInfo.role,
          spatial: partInfo.spatial || null,
          stageWidth: stageW,
          stageHeight: stageH,
          relaxSpatialGate: isNonSpanSpatialRetry,
          relaxCraftGate: attempt === 3
        }
      : { stageWidth: stageW, stageHeight: stageH, relaxCraftGate: attempt === 3 };
    // On final retry of a sub-part, if previous attempt failed on custom audioFx, relax to visual + physical recipe so the hero silhouette is never dropped!
    const effectivePartAudio = Boolean(customAudio && !(partInfo && attempt === 3 && /audioFx|silence|audio/i.test(lastError)));
    const sandbox = await runSandboxTest(extracted, resolvedKind, 2500, effectivePartAudio, signal, contractCheck);
    sandboxMs += Date.now() - tSb;
    if (sandbox.cancelled || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成" };
    if (!sandbox.ok) {
      lastError = `Sandbox render test failed: ${sandbox.error}`;
      emitPartStatus("retry", { reason: sandbox.error });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease fix the bug and output ONLY the corrected \`\`\`js code block.` });
      continue;
    }

    const assetId = partInfo ? uniqueId : (sandbox.meta.id || uniqueId);
    const entry = saveVerifiedGeneratedAsset({
      resolvedKind,
      assetId,
      normalized: extracted,
      meta: sandbox.meta,
      prompt,
      mode,
      sketchContext,
      stageSize: { width: stageW, height: stageH }
    });

    // Derive final child transform: strictly identity (zero squash) with real pixel centroid as pivotX/Y;
    // only on final-attempt fallback for a non-span part with residual drift, apply pure translation snap.
    let resolvedTransform = partInfo?.defaultTransform
      ? { ...partInfo.defaultTransform }
      : { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64, flipX: false, flipY: false };
    const measuredCentroid = sandbox.meta?.spatialMetrics?.centroid;
    if (Array.isArray(measuredCentroid) && measuredCentroid.length >= 2) {
      const mcx = Math.round(measuredCentroid[0]);
      const mcy = Math.round(measuredCentroid[1]);
      resolvedTransform.pivotX = mcx;
      resolvedTransform.pivotY = mcy;
      if (isNonSpanSpatialRetry && Array.isArray(partInfo?.spatial?.center)) {
        const [tcx, tcy] = partInfo.spatial.center;
        const dx = Math.round(tcx - mcx);
        const dy = Math.round(tcy - mcy);
        if (Math.hypot(dx, dy) > 12) {
          resolvedTransform.x = Math.max(-44, Math.min(44, dx));
          resolvedTransform.y = Math.max(-44, Math.min(44, dy));
        }
      }
    }

    emitPartStatus("done");
    return {
      ok: true,
      entry,
      meta: sandbox.meta,
      resolvedTransform,
      attempts: attempt,
      llmMs,
      sandboxMs
    };
  }
  if (partInfo) {
    emit({
      type: "part_status",
      stage: "part_error",
      status: "error",
      partId: partInfo.role,
      partName: partInfo.name,
      zOrder: partInfo.zOrder,
      reason: lastError || "Sub-part generation failed"
    });
  }
  return { ok: false, error: lastError || "Sub-part generation failed" };
}

export async function generateVfxAsset({
  targetKind,
  prompt,
  mode = "fast",
  customAudio = false,
  editAsset = null,
  sketchContext = null,
  regenerateWithSketch = false,
  multiPart = true,
  confirmBlueprint = false,
  approvedBlueprint = null,
  parentContract = null,
  explicitCardIds = [],
  referenceFidelity = 70,
  stageSize = null,
  resumeThinking = "",
  resumeCode = "",
  configOverride = null,
  onProgress = null,
  signal = null,
  handoffSignal = null
}) {
  const fidelityProfile = resolveFidelityProfile(referenceFidelity);
  const clampDim = v => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 128;
    return Math.max(32, Math.min(512, Math.round(Math.round(n) / 2) * 2));
  };
  const resolvedStageSize = {
    width: clampDim(stageSize?.width || parentContract?.stage?.width || approvedBlueprint?.stage?.width),
    height: clampDim(stageSize?.height || parentContract?.stage?.height || approvedBlueprint?.stage?.height)
  };
  const stageLabel = `${resolvedStageSize.width}x${resolvedStageSize.height}`;
  const coordSpaceLabel = resolvedStageSize.width === 128 && resolvedStageSize.height === 128 ? "stage_128" : `stage_${stageLabel}`;
  const cfg = { ...readAiConfig(), ...(configOverride || {}) };
  const isEdit = Boolean(editAsset?.kind && editAsset?.id);
  const resolvedKind = isEdit ? editAsset.kind : targetKind;
  const uniqueId = isEdit ? editAsset.id : `ai_${resolvedKind}_${Date.now().toString(36)}`;
  const initialThinking = String(resumeThinking || "").trim();
  const runTrace = {
    thinkingText: initialThinking,
    partialCode: String(resumeCode || "").trim(),
    model: activeModelLabel(cfg, mode),
    mode,
    targetKind: resolvedKind
  };
  const buildResumeDraft = () => (
    runTrace.thinkingText.trim()
      ? {
          thinkingText: runTrace.thinkingText.trim(),
          partialCode: runTrace.partialCode.trim(),
          model: runTrace.model,
          mode,
          targetKind: resolvedKind,
          prompt
        }
      : null
  );
  if (signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
  // PixelPipeline: what an AI writes can't be run on this computer (Node too old): said before it is asked, not after three paid attempts
  if (["body", "texture", "trait", "element"].includes(resolvedKind)) { const why = await whyNot(); if (why) throw new Error(why); }
  const tStart = Date.now();
  let llmMs = 0;
  let sandboxMs = 0;
  const emit = makeProgressEmitter(onProgress, cfg, mode, runTrace);

  let prevSourceForBackup = "";
  if (isEdit) {
    const existingCode = getGeneratedModuleSource(editAsset.kind, editAsset.id) || "";
    if (!existingCode) throw new Error(`找不到要编辑的 AI 资产源码 (${editAsset.kind}/${editAsset.id})`);
    if (!regenerateWithSketch) {
      return runSurgicalEdit({
        cfg,
        kind: resolvedKind,
        uniqueId,
        existingCode,
        prompt,
        mode,
        customAudio,
        sketchContext,
        parentContract,
        editRole: editAsset?.role || null,
        resumeThinking,
        resumeCode,
        onProgress,
        signal,
        handoffSignal
      });
    }
    prevSourceForBackup = existingCode;
  }

  // Context Compilation (Priompt Token Budget + @card L0/L1/L2 Distillation + KV-Cache Prefix + Fidelity Slider)
  const compiledCtx = compileGenerationContext({
    prompt,
    targetKind: resolvedKind,
    explicitCardIds,
    referenceFidelity: fidelityProfile.value,
    stageSize: resolvedStageSize,
    editAsset,
    cardStore: defaultCardStore
  });
  if (compiledCtx.matchedCards.length) {
    const labels = compiledCtx.matchedCards.map(c => `@${c.name}[${c.level}]`).join("、");
    emit({
      stage: "context",
      text: `上下文已对齐 (${compiledCtx.tokenReport.used}/${compiledCtx.tokenReport.budget}t · 相关性 ${fidelityProfile.value}% ${fidelityProfile.labelZh} / temp=${fidelityProfile.temperature})：命中参考卡 ${labels}`
    });
  } else {
    emit({
      stage: "context",
      text: `上下文已对齐（相关性 ${fidelityProfile.value}% ${fidelityProfile.labelZh} / temp=${fidelityProfile.temperature}，自由原创模式）`
    });
  }

  // Two-Stage Spatiotemporal Contract -> Promise.all Concurrent Multi-Part Composite Body Generation
  const enableMultiPart =
    !isEdit &&
    resolvedKind === "body" &&
    multiPart !== false &&
    !sketchContext?.curves?.length;

  if (enableMultiPart) {
    let blueprint = approvedBlueprint;
    const isDeep = mode === "deep";
    if (!blueprint) {
      emit({
        stage: isDeep && !initialThinking ? "thinking" : "blueprint",
        text: initialThinking
          ? "阶段 1/2：基于已编辑思考方案直接规划时空契约..."
          : (isDeep ? "[深度] 阶段 1/2：正在结合参考卡进行深度分镜与时空契约思考..." : "[快速] 阶段 1/2：正在极速规划复合主体时空契约...")
      });
      let bpRaw = "";
      if (!handoffSignal?.aborted) {
        const useDeepTurn = isDeep && !initialThinking;
        // Lean Stage 1 context: L1 topology/CoT only (zero 1800-char JS drawing source!) + dedicated JSON planner system prompt
        const bpCtx = compileGenerationContext({
          prompt,
          targetKind: resolvedKind,
          budget: 2000,
          maxCardLevel: "L1",
          explicitCardIds,
          referenceFidelity: fidelityProfile.value,
          stageSize: resolvedStageSize,
          editAsset,
          cardStore: defaultCardStore
        });
        const fidelityDirective = fidelityProfile.lockTopology
          ? `\n【高相关性拓扑锁定（${fidelityProfile.value}% · 严格复刻）】：务必严格沿用参考卡拓扑中的核心部件角色、帧窗比例与空间几何模式，为每个相关部件准确填写对应 sourceCardId，仅按用户新词调整元素/方向！`
          : fidelityProfile.tier === "creative"
            ? `\n【高创造性模式（${fidelityProfile.value}% · 自由原创）】：鼓励打破常规模板，自由构想新颖的多层部件拆分、动态视角与节奏曲线！`
            : "";
        const bpPrompt = [
          useDeepTurn
            ? `请先在 <thinking>...</thinking> 标签内进行简洁、高密度的深度视觉与编排思考（140-260字，规划整体剪影、三拍节奏、共享 ${stageLabel} 舞台坐标 anchors、每个子部件绝对空间 spatial、zOrder 与帧窗），随后在标签外输出紧凑合法 JSON 契约（每条 description/contactNote 控制在 24 字以内，所有部件共享 ${stageLabel} 绝对坐标，严禁依赖外层位移或压扁）：`
            : `请直接输出共享 ${stageLabel} 舞台坐标系 (coordSpace="${coordSpaceLabel}") 的紧凑合法复合主体时空契约 JSON（不要思考、不要多余解释、每条 description/contactNote 控制在 24 字以内），按 zOrder 从底到顶编排 2-4 个独立部件；必须为每个部件写出绝对舞台空间 spatial (mode: plane|span|point, center, span部件填from/to, bounds, aspectRatio, facingDeg, contactNote)，确保跨距部件端点与命中核心、地面波纹中心在 ${stageLabel} 坐标上精准重合，并仅将 1 个核心部件标记 isPrimaryAudio: true：`,
          fidelityDirective,
          buildCompositeContractPromptSchema(resolvedStageSize),
          `\n${bpCtx.contextPrompt}`,
          initialThinking ? `\n${buildThinkingHandoffMessage(initialThinking)}` : ""
        ].filter(Boolean).join("\n");
        const tBp = Date.now();
        const bpBridge = createDeepThinkingStreamBridge(
          ev => emit(ev.stage === "streaming" ? { ...ev, text: `[${isDeep ? "深度" : "快速"}] 阶段 1/2：正在接收时空契约 (${ev.chars || 0} 字符)...` } : ev),
          useDeepTurn
        );
        try {
          bpRaw = await invokeModel(cfg, buildContractPlannerSystemPrefix(resolvedStageSize), [{ role: "user", content: bpPrompt }], {
            mode: useDeepTurn ? "deep" : "fast",
            maxTokensOverride: useDeepTurn ? 6144 : 2400,
            temperature: fidelityProfile.stage1Temp,
            timeoutMs: useDeepTurn ? 45000 : 25000,
            idleTimeoutMs: useDeepTurn ? 25000 : 15000,
            maxNetTries: 1,
            allowContinue: false,
            forceDisableThinking: !useDeepTurn,
            maxThinkingMs: useDeepTurn ? 18000 : null,
            signal,
            handoffSignal: useDeepTurn ? handoffSignal : null,
            onProgress: bpBridge
          });
          llmMs += Date.now() - tBp;
        } catch (err) {
          llmMs += Date.now() - tBp;
          if (err?.code === "CANCELLED" || signal?.aborted) {
            return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
          }
          if (isFatalChannelError(err)) {
            const msg = err?.message || "AI 通道不可用，请检查 AI 配置与网络连接";
            emit({ stage: "error", text: `阶段 1/2 通道失败：${msg}` });
            return { ok: false, error: msg, resumeDraft: buildResumeDraft() };
          }
          emit({
            stage: "blueprint_fallback",
            text: `阶段 1/2 响应较慢 (${String(err?.message || "超时").slice(0, 48)})，已秒级切换启发式时空契约进入并发出码...`
          });
        }
      }
      const inlineThink = String(bpRaw || "").match(/<thinking>([\s\S]*?)<\/thinking>/i)?.[1]?.trim() || "";
      if (isDeep && inlineThink && !runTrace.thinkingText.trim()) {
        runTrace.thinkingText = appendThinkingCap(runTrace.thinkingText, inlineThink, 16000);
        emit({ stage: "thinking", thinkingDelta: inlineThink, chars: inlineThink.length });
      }
      blueprint = parseOrBuildBlueprint({
        rawText: bpRaw,
        prompt,
        matchedCards: compiledCtx.matchedCards,
        getCardFn: id => defaultCardStore.getCard(id),
        referenceFidelity: fidelityProfile.value,
        stageSize: resolvedStageSize
      });
    }

    emit({
      type: "blueprint",
      stage: "blueprint_ready",
      text: `时空契约已确立：${blueprint.parts.length} 个部件 [${blueprint.parts.map(p => `Z${p.zOrder}:${p.name}(f${p.frameStart}-${p.frameEnd})`).join(" → ")}]`,
      blueprint
    });

    if (confirmBlueprint && !approvedBlueprint) {
      return {
        ok: true,
        blueprintPending: true,
        blueprint,
        contract: blueprint,
        matchedCards: compiledCtx.matchedCards,
        tokenReport: compiledCtx.tokenReport
      };
    }

    const groupId = `grp_${Date.now().toString(36)}`;
    const frozenDeepNotes = (runTrace.thinkingText || initialThinking || "").trim();
    // Preserve user's chosen `mode`; suppress unrelated GOLDEN_BODY_REF whenever a sub-part binds a specific `@card`
    const basePartTargetWithAudio = buildPromptForTarget("body", prompt, uniqueId, { mode, customAudio: true, suppressGenericRef: false, stageSize: resolvedStageSize });
    const basePartTargetVisualOnly = buildPromptForTarget("body", prompt, uniqueId, { mode, customAudio: false, suppressGenericRef: false, stageSize: resolvedStageSize });
    const cardBoundTargetWithAudio = buildPromptForTarget("body", prompt, uniqueId, { mode, customAudio: true, suppressGenericRef: true, stageSize: resolvedStageSize });
    const cardBoundTargetVisualOnly = buildPromptForTarget("body", prompt, uniqueId, { mode, customAudio: false, suppressGenericRef: true, stageSize: resolvedStageSize });

    for (const part of blueprint.parts) {
      emit({
        type: "part_status",
        stage: "part_queued",
        status: "queued",
        partId: part.role,
        partName: part.name,
        zOrder: part.zOrder,
        frameStart: part.frameStart,
        peakFrame: part.peakFrame,
        frameEnd: part.frameEnd,
        chars: 0
      });
    }

    emit({
      stage: "parallel_parts",
      text: `阶段 2/2：${frozenDeepNotes ? "已冻结深度思考结论，" : ""}并发生成 ${blueprint.parts.length} 个契约约束子部件...`
    });

    const settled = await Promise.all(
      blueprint.parts.map((part, pIdx) => {
        const partCustomAudio = Boolean(customAudio && part.isPrimaryAudio);
        const boundCardId = part.sourceCardId || null;
        const partCtx = compileGenerationContext({
          prompt,
          targetKind: "body",
          budget: boundCardId ? (fidelityProfile.tier === "strict" ? 8600 : 7600) : 4200,
          boundCardId,
          explicitCardIds,
          referenceFidelity: fidelityProfile.value,
          stageSize: resolvedStageSize,
          contract: blueprint,
          blueprintPart: part,
          cardStore: defaultCardStore
        });
        const hasBoundCard = Boolean(partCtx.boundCardMeta);
        const chosenTarget = hasBoundCard && fidelityProfile.tier !== "creative"
          ? (partCustomAudio ? cardBoundTargetWithAudio : cardBoundTargetVisualOnly)
          : (partCustomAudio ? basePartTargetWithAudio : basePartTargetVisualOnly);
        const partId = `${uniqueId}_p${pIdx + 1}_${String(part.role || "part").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 32)}`; // PixelPipeline: it becomes a file name
        const sysMsg = chosenTarget.system;
        const fidelityTailNote = hasBoundCard
          ? (fidelityProfile.tier === "strict"
              ? `【相关性 ${fidelityProfile.value}%·严格复刻】请高度忠实还原上方绑定参考卡的几何原语、粒子配方与视觉节奏！`
              : fidelityProfile.tier === "creative"
                ? `【相关性 ${fidelityProfile.value}%·自由原创】请以参考卡为灵感大胆原创独特造型与动态表现！`
                : `务必严格继承上方绑定参考卡的几何原语、朝向与像素高对比层次！`)
          : "";
        // High-recency ordering: contract & task -> frozen notes -> FULL untruncated bound @card inheritance block -> strict output command
        const usrMsg = [
          partCtx.taskHeader || partCtx.contextPrompt,
          chosenTarget.user,
          frozenDeepNotes ? `<finalized_design_notes>\n${frozenDeepNotes.slice(0, 2600)}\n</finalized_design_notes>` : "",
          partCtx.cardKnowledgeBlock ? `\n## 绑定参考卡完整基座与继承规范\n${partCtx.cardKnowledgeBlock}` : "",
          `严格契约要求：导出 module.id="${partId}"，durationSec=${part.durationSec}，audio.material="${part.audioMaterial}"${partCustomAudio ? "（本部件为主音频核心，须实现高质量 audioFx(L, R, ctx)）" : "（辅助部件无需编写 audioFx，专注极致视觉剪影）"}。${fidelityTailNote}不要再输出思考过程，只输出一个 \`\`\`js ... \`\`\` 代码块。`
        ].filter(Boolean).join("\n\n");

        return generatePartCodeWithRetries({
          cfg,
          resolvedKind: "body",
          uniqueId: partId,
          systemPrompt: sysMsg,
          userPrompt: usrMsg,
          prompt: `${prompt} [${part.name}]`,
          mode,
          customAudio: partCustomAudio,
          sketchContext: null,
          initialThinking: "",
          emit,
          signal,
          handoffSignal: null,
          partInfo: part,
          boundCardMeta: partCtx.boundCardMeta || null,
          fidelityProfile,
          stageSize: resolvedStageSize
        }).then(r => ({ part, res: r }));
      })
    );

    const okParts = [];
    const failedErrors = [];
    for (const item of settled) {
      if (item.res?.ok) {
        llmMs += item.res.llmMs || 0;
        sandboxMs += item.res.sandboxMs || 0;
        okParts.push({
          role: item.part.role,
          name: item.part.name,
          zOrder: item.part.zOrder,
          zone: item.part.zone,
          frameStart: item.part.frameStart,
          peakFrame: item.part.peakFrame,
          frameEnd: item.part.frameEnd,
          peakU: item.part.peakU,
          fitToWindow: true,
          anchorRef: item.part.anchorRef,
          spatial: item.part.spatial,
          localBox: item.part.localBox,
          transform: item.res.resolvedTransform || item.part.defaultTransform,
          audioMaterial: item.part.audioMaterial,
          isPrimaryAudio: item.part.isPrimaryAudio,
          entry: item.res.entry,
          meta: item.res.meta
        });
      } else if (item.res?.cancelled) {
        return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
      } else if (item.res?.error) {
        failedErrors.push(`${item.part.name}: ${item.res.error}`);
      }
    }

    if (okParts.length > 0) {
      okParts.sort((a, b) => (a.zOrder ?? 30) - (b.zOrder ?? 30));
      return {
        ok: true,
        isJson: false,
        edited: false,
        mode,
        referenceFidelity: fidelityProfile.value,
        fidelityTier: fidelityProfile.tier,
        targetKind: "body",
        groupId,
        blueprint,
        contract: blueprint,
        parts: okParts,
        partialErrors: failedErrors,
        matchedCards: compiledCtx.matchedCards,
        tokenReport: compiledCtx.tokenReport,
        entry: okParts[0].entry,
        meta: okParts[0].meta,
        timing: { totalMs: Date.now() - tStart, llmMs, sandboxMs }
      };
    }
    if (failedErrors.length) {
      emit({ stage: "fallback", text: `多部件并发降级为单体生成：${failedErrors[0]}` });
    }
  }

  const built = buildPromptForTarget(resolvedKind, prompt, uniqueId, { mode, existingCode: "", customAudio, sketchContext, stageSize: resolvedStageSize });
  const isDeepSingle = mode === "deep";
  const enrichedSystem = built.system;
  const deepThinkHint = isDeepSingle && !initialThinking && !built.isJson
    ? "\n\n【深度思考要求】请先在 `<thinking>...</thinking>` 标签内简要梳理造型、像素层次与物理节奏（100-220字），再在标签外输出完整单一的 ```js ... ``` 代码块。"
    : "";
  const enrichedUser = `${compiledCtx.contextPrompt}\n\n${built.user}${deepThinkHint}`;

  const messages = [{
    role: "user",
    content: initialThinking ? `${enrichedUser}\n\n${buildThinkingHandoffMessage(initialThinking)}` : enrichedUser
  }];
  if (initialThinking) {
    emit({ stage: "handoff", chars: initialThinking.length, handoffReason: "resume" });
  }
  let lastError = "";

  for (let attempt = 1; attempt <= 3; attempt++) {
    if (signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
    let raw = "";
    const tLlm = Date.now();
    emit({ stage: "llm_wait", attempt });
    const disableThink = resolveModeThinkingFlag(mode, { initialThinking, attempt });
    const singleBridge = createDeepThinkingStreamBridge(ev => emit({ ...ev, attempt }), !disableThink);
    try {
      raw = await invokeModel(cfg, enrichedSystem, messages, {
        mode,
        temperature: fidelityProfile.temperature,
        onProgress: singleBridge,
        signal,
        handoffSignal: initialThinking ? null : handoffSignal,
        forceDisableThinking: disableThink
      });
      llmMs += Date.now() - tLlm;
    } catch (err) {
      llmMs += Date.now() - tLlm;
      if (err?.code === "CANCELLED" || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
      if (err?.nonRetryable) return { ok: false, error: err.message, resumeDraft: buildResumeDraft() };
      lastError = err?.message || String(err);
      if (attempt < 3) {
        emit({ stage: "retry", attempt, reason: lastError });
        if (err?.code === "REASONING_EXHAUSTED" || err?.code === "TRUNCATED") {
          messages.splice(1);
          messages.push({
            role: "user",
            content: built.isJson
              ? "Previous attempt hit token limit. Keep thinking ultra-brief and return ONLY compact valid JSON."
              : "Previous attempt hit token limit. Keep internal thinking ultra-brief (<250 words) and write a clean, complete JS module inside a single ```js ... ``` block."
          });
        }
        continue;
      }
      return { ok: false, error: lastError, resumeDraft: buildResumeDraft() };
    }
    const extracted = extractCodeBlock(raw);

    if (built.isJson) {
      try {
        const obj = JSON.parse(extracted);
        if (resolvedKind === "palette") {
          if (!Array.isArray(obj.colors) || obj.colors.length !== 7) {
            throw new Error("colors must be an array of exactly 7 hex strings");
          }
          obj.id = uniqueId;
          obj.type = "palette";
          obj.custom = true;
          obj.aiGenerated = true;
        }
        return {
          ok: true,
          isJson: true,
          edited: isEdit,
          mode,
          targetKind: resolvedKind,
          data: obj,
          attempts: attempt,
          timing: { totalMs: Date.now() - tStart, llmMs, sandboxMs }
        };
      } catch (err) {
        lastError = `JSON parse/schema error: ${err.message}`;
        emit({ stage: "retry", attempt, reason: "JSON 格式错误" });
        messages.splice(1);
        messages.push({ role: "assistant", content: raw });
        messages.push({ role: "user", content: `The output failed validation: ${lastError}. Please return ONLY valid JSON.` });
        continue;
      }
    }

    // JS ESM plugin path: static safety check -> Node Worker 5-frame sandbox
    emit({ stage: "safety", attempt });
    const normalized = normalizeImportsToSdkWeb(extracted);
    const safety = staticSafetyCheck(normalized);
    if (!safety.ok) {
      lastError = `Static safety check failed: ${safety.issues.join("; ")}`;
      emit({ stage: "retry", attempt, reason: safety.issues[0] || "安全校验未通过" });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease fix and output ONLY the corrected \`\`\`js code block.` });
      continue;
    }

    emit({ stage: "sandbox", attempt });
    const tSb = Date.now();
    const sandbox = await runSandboxTest(normalized, resolvedKind, 2500, customAudio, signal, {
      stageWidth: resolvedStageSize.width,
      stageHeight: resolvedStageSize.height
    });
    const ppName = sandbox.ok ? nameProblem(resolvedKind, sandbox.meta.id || uniqueId, uniqueId, isEdit) : null; // PixelPipeline
    if (ppName) { sandbox.ok = false; sandbox.error = ppName; }
    sandboxMs += Date.now() - tSb;
    if (sandbox.cancelled || signal?.aborted) return { ok: false, cancelled: true, error: "已取消生成", resumeDraft: buildResumeDraft() };
    if (!sandbox.ok) {
      lastError = `Sandbox render test failed: ${sandbox.error}`;
      emit({ stage: "retry", attempt, reason: sandbox.error });
      messages.splice(1);
      messages.push({ role: "assistant", content: raw });
      messages.push({ role: "user", content: `${lastError}\nPlease fix the bug and output ONLY the corrected \`\`\`js code block.` });
      continue;
    }

    // Passed all gates -> persist via shared helper
    const assetId = isEdit ? uniqueId : (sandbox.meta.id || uniqueId);
    const entry = saveVerifiedGeneratedAsset({
      resolvedKind,
      assetId,
      normalized,
      meta: sandbox.meta,
      prompt,
      mode,
      sketchContext,
      prevSourceForBackup,
      isEdit,
      stageSize: resolvedStageSize
    });

    const singleContract = resolvedKind === "body" && !isEdit
      ? buildSinglePartContract({
          prompt,
          name: sandbox.meta?.name || entry.name,
          role: "hero_core",
          paletteId: sandbox.meta?.defaultPalette || "azure",
          totalFrames: Math.max(16, Math.round((sandbox.meta?.durationSec || 1.0) * 24)),
          audioMaterial: "impact",
          stageSize: resolvedStageSize
        })
      : null;

    return {
      ok: true,
      isJson: false,
      edited: isEdit,
      hasBackup: entry.hasBackup,
      mode,
      targetKind: resolvedKind,
      ...(singleContract
        ? {
            groupId: `grp_${Date.now().toString(36)}`,
            blueprint: singleContract,
            contract: singleContract,
            parts: [
              {
                role: singleContract.parts[0].role,
                name: sandbox.meta?.name || entry.name,
                zOrder: 30,
                zone: "hero_body",
                frameStart: singleContract.parts[0].frameStart,
                peakFrame: singleContract.parts[0].peakFrame,
                frameEnd: singleContract.parts[0].frameEnd,
                peakU: singleContract.parts[0].peakU,
                fitToWindow: true,
                anchorRef: "center",
                spatial: singleContract.parts[0].spatial,
                localBox: singleContract.parts[0].localBox,
                transform: {
                  ...singleContract.parts[0].defaultTransform,
                  ...(Array.isArray(sandbox.meta?.spatialMetrics?.centroid)
                    ? {
                        pivotX: Math.round(sandbox.meta.spatialMetrics.centroid[0]),
                        pivotY: Math.round(sandbox.meta.spatialMetrics.centroid[1])
                      }
                    : {})
                },
                audioMaterial: "impact",
                isPrimaryAudio: true,
                entry,
                meta: sandbox.meta
              }
            ]
          }
        : {}),
      matchedCards: compiledCtx.matchedCards,
      tokenReport: compiledCtx.tokenReport,
      entry,
      meta: sandbox.meta,
      attempts: attempt,
      timing: { totalMs: Date.now() - tStart, llmMs, sandboxMs }
    };
  }

  return { ok: false, error: lastError || "Generation failed after 3 attempts", resumeDraft: buildResumeDraft() };
}
