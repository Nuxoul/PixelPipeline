/**
 * Effect modules written by another AI (MCP; mcp/tools-character.mjs "effect_code", docs/MCP-全部开放.md): new bodies, textures, traits and elements, i.e. code.
 * They go the way of the workbench's own AI: the same instructions, the same word list, the same checks, and the code only ever runs in the helper process
 * (ai/pp-sandbox/). What doesn't pass isn't saved. Addresses /api/pp/mcp/assets/…
 *   GET  guide?kind=&sound=     what such a module must be like, with an id for a new one         GET list           GET code?kind=&id=   → { code, rev }
 *   POST try   { kind, code, sound? }                     → { meta, look, clip } (as /api/pp/mcp/try) or 422 with what to correct
 *   POST save  { kind, code, sound?, about?, replace?: { id, rev } }   → { kind, id, name, rev, undo }       POST remove { kind, id }
 */
import fs from "node:fs";
import path from "node:path";
import { createRegistry } from "./sdk/assets/registry.js";
import { encodePngRgba } from "./sdk/core/media-encode.js";
import { buildClip } from "./sdk/export/pp-clip.js";
import { keepUndo, textRev } from "./sdk/export/pp-effects.mjs";
import { compileVfxFile as compileFile } from "./sdk/core/vfx-file.js";
import { PLAIN_NAME, buildPromptForTarget, normalizeImportsToSdkWeb, staticSafetyCheck, runSandboxTest, readGeneratedManifest, writeGeneratedManifest, saveBackupSnapshot, hasBackupSnapshot } from "./ai/generator.mjs";
import { describeModules, renderInHelper, whyNot, PREVIEW_MS } from "./ai/pp-sandbox/client.mjs";
import { studioRegistry, modulesOf } from "./ai/pp-sandbox/studio.mjs";

const KINDS = ["body", "texture", "trait", "element"], fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more }), png = (w, h, rgba) => `data:image/png;base64,${encodePngRgba(w, h, rgba).toString("base64")}`;
const kindOf = k => { if (!KINDS.includes(k)) throw fail(400, `kind must be one of: ${KINDS.join(", ")}`); return k; }, fileOf = (dir, kind, id) => path.join(dir, ".generated", kind, `${id}.js`), text = f => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
function own(dir, kind, id) { kindOf(kind); const src = PLAIN_NAME.test(id || "") ? text(fileOf(dir, kind, id)) : null; if (src === null) throw fail(404, `没有「${String(id).slice(0, 60)}」这个 AI 写的素材`); return src; }

/** an effect that shows the module: a body by itself, the others on a slash */
function showcase(kind, id) {
  const node = (nid, type, data) => ({ id: nid, type, x: 0, y: 0, data }), ribbon = node("r", "ribbon", { seed: 101, frameStart: 0, frameEnd: 11, peakFrame: 4, geometry: { mode: "center", center: [[28, 64], [50.8, 24.5], [107.5, 68], [75.2, 100.2]], inner: [[34, 68], [51, 39], [93, 70], [69, 94]], width: { start: 0.08, peak: 13, end: 0.12, peakAt: 0.6 }, bias: 0.25, flip: true } });
  const nodes = kind === "body" ? [node("b", "body", { assetId: id, frameStart: 0 })] : [ribbon, node("m", kind, { assetId: id, ...(kind === "trait" ? { params: {} } : {}) })];
  return { format: "vfx-file/1", id: "try", name: "try", category: "attack", elements: [], pipeline: "pixel", playback: { mode: "oneshot", frames: 14, fps: 24 }, anchor: { type: "body", offset: [0, 0], scale: 1 }, graph: { nodes, wires: kind === "body" ? [] : [{ id: "w", from: "m", to: "r", port: kind }] }, stage: { triggerFrame: 4 } };
}

/** every gate the workbench's own AI has to pass → { source, meta, clip } */
async function passed(b) {
  const kind = kindOf(b.kind), why = await whyNot();
  if (why) throw fail(503, why);
  if (typeof b.code !== "string" || !b.code.trim()) throw fail(400, "code is missing");
  const source = normalizeImportsToSdkWeb(b.code.replace(/^\s*```(?:js|javascript|mjs)?\s*\r?\n|\r?\n```\s*$/g, "").trim()), s = staticSafetyCheck(source);
  if (!s.ok) throw fail(422, s.issues.join("\n"), { problems: s.issues });
  const t = await runSandboxTest(source, kind, 2500, b.sound === true, null, { craft: false });
  if (!t.ok) throw fail(422, t.error, { problems: [t.error] });
  if (!PLAIN_NAME.test(t.meta?.id || "")) throw fail(422, "The id must be a plain name: letters, digits, _ and -, at most 80");
  const id = t.meta.id, [d] = await describeModules([{ kind, id, source }]);
  if (d.error) throw fail(422, d.error);
  const never = () => { throw new Error("drawn in the helper process only"); }, registry = createRegistry([], [{ ...d.meta, ...Object.fromEntries(d.does.map(k => [k, never])), type: kind, id }]), file = showcase(kind, id), project = compileFile(file, registry);
  let r;
  try { r = await renderInHelper({ project, modules: [{ kind, id, name: t.meta.name, source }] }, { ms: PREVIEW_MS }); } catch (err) { throw fail(422, err.message); }
  const c = buildClip({ file, project, render: r.render });
  if (!c) throw fail(422, "Nothing is drawn in the preview: all frames are empty");
  return { kind, id, source, meta: t.meta, clip: { ...c, front: png(c.w * c.count, c.h, c.front), back: c.back && png(c.w * c.count, c.h, c.back) } };
}

const GET = {
  guide(dir, q) {
    const kind = kindOf(q.kind), id = `ai_${kind}_${Date.now().toString(36)}`;
    return { kind, id, text: buildPromptForTarget(kind, "", id, { mode: "fast", customAudio: q.sound === "1" }).system.replace(/^1\. Output ONLY raw JavaScript[^\n]*$/m, '1. Give the whole module as one string in "code".') };
  },
  async list(dir) { const about = new Map(readGeneratedManifest().assets.map(a => [`${a.kind}|${a.id}`, a])); return { items: modulesOf(await studioRegistry(dir)).map(m => ({ kind: m.kind, id: m.id, name: m.name || about.get(`${m.kind}|${m.id}`)?.name || m.id, description: m.told?.meta.description || "", ...(m.error ? { error: m.error } : {}) })) }; },
  code(dir, q) { const code = own(dir, q.kind, q.id); return { kind: q.kind, id: q.id, code, rev: textRev(code) }; }
};

/** one change of a module and of the list, that comes back as one */
function written(dir, kind, id, source, entry, words) {
  const file = fileOf(dir, kind, id), list = path.join(dir, ".generated", "manifest.json"), before = text(file), listBefore = text(list), m = readGeneratedManifest();
  m.assets = [...(entry ? [entry] : []), ...m.assets.filter(a => !(a.kind === kind && a.id === id))];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (source === null) { const trash = path.join(dir, ".generated", ".history", kind); fs.mkdirSync(trash, { recursive: true }); const to = path.join(trash, `${id}.deleted-${Date.now()}.js`); fs.renameSync(file, to); writeGeneratedManifest(m); const rel = f => path.relative(dir, f).replace(/\\/g, "/"); return keepUndo(dir, { text: words, files: [{ rel: rel(list), before: listBefore, after: textRev(text(list)) }], moves: [{ from: rel(file), to: rel(to) }] }); }
  fs.writeFileSync(file, source, "utf8");
  writeGeneratedManifest(m);
  return keepUndo(dir, { text: words, files: [{ rel: `.generated/${kind}/${id}.js`, before, after: textRev(source) }, { rel: ".generated/manifest.json", before: listBefore, after: textRev(text(list)) }] });
}

const POST = {
  async try(_, b) { const { id, kind, meta, clip } = await passed(b); return { id, kind, meta, ...clip, name: meta.name }; },
  async save(dir, b) {
    const { kind, id, source, meta } = await passed(b), was = b.replace && typeof b.replace === "object" ? own(dir, kind, b.replace.id) : null;
    if (was !== null) {
      if (b.replace.id !== id) throw fail(422, `The id must stay exactly "${b.replace.id}"`);
      if (textRev(was) !== b.replace.rev) throw fail(409, "这个素材在你读了以后又改过", { changed: true });
      saveBackupSnapshot(kind, id, was);
    } else if (fs.existsSync(fileOf(dir, kind, id)) || createRegistry([], []).get(kind, id)) throw fail(409, `已经有叫「${id}」的了。新的要用别的 id（guide 会给一个），改已有的要先读它的代码`);
    const old = readGeneratedManifest().assets.find(a => a.kind === kind && a.id === id) || {};
    const entry = { ...old, kind, id, name: meta.name, description: meta.description || String(b.about || "").slice(0, 48), prompt: String(b.about || old.prompt || "").slice(0, 2000), mode: "mcp", hasBackup: hasBackupSnapshot(kind, id), url: `/api/generated/module?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&v=${Date.now()}`, createdAt: new Date().toISOString() };
    return { kind, id, name: meta.name, rev: textRev(source), undo: written(dir, kind, id, source, entry, was !== null ? `改了 AI 素材「${meta.name}」` : `存了一个新的 AI 素材「${meta.name}」`) };
  },
  remove(dir, b) { own(dir, b.kind, b.id); const name = readGeneratedManifest().assets.find(a => a.kind === b.kind && a.id === b.id)?.name || b.id; return { kind: b.kind, id: b.id, name, undo: written(dir, b.kind, b.id, null, null, `删了 AI 素材「${name}」`) }; }
};

/** → plain data, or null: not an address of ours */
export async function handleAssets(method, what, b, projectsDir) { const t = method === "GET" ? GET : method === "POST" ? POST : null; return t && Object.hasOwn(t, what) ? t[what](projectsDir, b || {}) : null; }
