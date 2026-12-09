// node pixel/test/fx-new.test.mjs — effects made with the new page (upstream 2.9): pictures that aren't square, placed and turned layers, several parts in one node, the new sounds:
// in the export, on a character, through the MCP server's form, and with an AI-made part in the guarded process. And: an effect from before sounds as before.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const S = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "vfx", "vfx-studio"), DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pp-new-")), imp = f => import(pathToFileURL(path.join(S, f)).href);
process.env.VFX_AI_CONFIG = path.join(DIR, "ai.json");
const { studioRegistry, renderAny, modulesOf } = await imp("ai/pp-sandbox/studio.mjs"), { stopHelper } = await imp("ai/pp-sandbox/client.mjs"), { compileVfxFile, createVfxFile, validateVfxFile } = await imp("sdk/core/vfx-file.js"), { createRegistry } = await imp("sdk/assets/registry.js"), { renderClip } = await imp("sdk/core/pipeline.js"), { runEngineExport } = await imp("sdk/export/node-export.mjs"), E = await imp("sdk/export/pp-effects.mjs"), { formOf, fileOf } = await imp("ai/pp-effect-form.mjs"), { bakeClipAudio } = await imp("sdk/audio/clip-audio.js"), { bakeClipAudio: classic } = await imp("sdk/audio/pp-classic-audio.js");
const tf = (o = {}) => ({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, ...o }), make = (name, w, h, nodes, wires = []) => { const f = createVfxFile("blank", { name }); f.stage = { ...f.stage, width: w, height: h }; f.graph = { nodes, wires }; return f; };

try {
  // ─── sizes ───
  const R = createRegistry([]), node = { id: "b", type: "body", x: 0, y: 0, data: { assetId: "hit_burst", transform: tf({ y: 6 }) } };
  let square = null;
  for (const [w, h] of [[128, 128], [128, 384], [384, 128]]) {
    const f = make(`n${w}x${h}`, w, h, [node]), key = `file:${f.name}.vfx.json`, v = validateVfxFile(f);
    fs.writeFileSync(path.join(DIR, `${f.name}.vfx.json`), JSON.stringify(f));
    const c = await E.effectClip(key, DIR), { key: _, v: __, name: ___, ...rest } = c;
    if (!square) { square = rest; check(v.ok && c.w > 10 && c.front, `${w}×${h}: a clip for a character (${c.w}×${c.h})`); } else check(v.ok && same(rest, square), `${w}×${h}: the same clip, with the same places in it`);
    const out = path.join(DIR, "out", f.name), r = await runEngineExport({ file: f, registry: await studioRegistry(DIR), options: { targets: ["generic", "unity"] }, outDir: out });
    check(r.files.length > 4, `${w}×${h}: exported (${r.files.length} files)`);
  }

  // ─── through the form of the MCP server ───
  const child = { id: "k1", type: "body", x: 0, y: 0, data: { assetId: "black_hole_v29", transform: tf({ x: 9 }) } }, pal = { id: "pal", type: "palette", x: 0, y: 0, data: { assetId: "crimson" } };
  const f = make("组", 128, 128, [pal, { id: "a", type: "body", x: 0, y: 0, data: { assetId: "hit_burst", frameStart: 0, transform: tf({ x: 12, y: -4, scaleX: 1.5, scaleY: 1.5, rotationDeg: 30, flipX: true }) } }, { id: "c", type: "composite", x: 0, y: 0, data: { name: "几个部件", transform: tf(), children: [child] } }], [{ id: "w1", from: "pal", to: "a", port: "palette" }, { id: "w2", from: "pal", to: "c", port: "palette" }]), form = formOf(f), L = form.layers[0], by = (file, id) => file.graph.nodes.find(n => n.id === id);
  check(form.layers.length === 1 && L.data.offsetX === 12 && L.data.offsetY === -4 && L.data.scale === 1.5, "a body that was placed in the page: the form says where it is");
  let q = fileOf(form, R, { original: f });
  check(!q.problems.length && same(by(q.file, "a").data.transform, by(f, "a").data.transform) && same(by(q.file, "c"), by(f, "c")) && q.file.graph.wires.length === 2, "sent back as it is: nothing changes, the node with several parts is kept");
  q = fileOf({ ...form, layers: [{ ...L, palette: "azure", data: { ...L.data, offsetX: 20, scale: 3 } }] }, R, { original: f });
  check(same(by(q.file, "a").data.transform, { ...by(f, "a").data.transform, x: 20, scaleX: 3, scaleY: 3 }), "moved and made bigger by the AI: it moves, turned and mirrored stays");
  check(by(q.file, "pal") && q.file.graph.wires.some(w => w.from === "pal" && w.to === "c"), "another colour for it: the node with several parts keeps its own");

  // ─── an AI's part that was written for a tall picture ───
  const text = `export default { id: "x", name: "tall", durationSec: 0.8, draw(surf) { surf.disk(surf.w / 2, surf.h * 0.75, 20, 5, 1, 0); surf.softDisc(surf.w / 2, surf.h * 0.5, 18, 4, 0.5); return { headX: 64, headY: 64, impact: 1, energy: 1 }; } };`, size = { stageWidth: 128, stageHeight: 384 };
  fs.mkdirSync(path.join(DIR, ".generated", "body"), { recursive: true }); fs.writeFileSync(path.join(DIR, ".generated", "body", "ai_tall.js"), text); fs.writeFileSync(path.join(DIR, ".generated", "manifest.json"), JSON.stringify({ assets: [{ kind: "body", id: "ai_tall", name: "tall", ...size }] }));
  const reg = await studioRegistry(DIR), m = modulesOf(reg)[0];
  if (m.refused) check(/Node/.test(m.error), `this Node can't lock it up, so it isn't run: ${m.error}`);
  else {
    const asset = (await import(`data:text/javascript,${encodeURIComponent(text)}`)).default, plain = createRegistry([], [{ ...asset, ...size, type: "body", id: "ai_tall" }]), t = make("t", 128, 384, [{ ...node, data: { assetId: "ai_tall", transform: tf({ x: 5, scaleX: 1.2, rotationDeg: 20 }) } }]);
    const there = (await renderAny(compileVfxFile(t, reg), reg)).render, here = renderClip(compileVfxFile(t, plain), plain), bytes = r => Buffer.concat(r.frames.flatMap(x => [Buffer.from(x.front.buffer), Buffer.from(x.back.buffer)]));
    check(bytes(there).equals(bytes(here)) && bytes(here).some((b, i) => i % 4 === 3 && b > 0 && b < 255), "128×384, turned, with soft pixels: the guarded process draws exactly what the renderer draws");
  }

  // ─── sound ───
  const old = JSON.parse(fs.readFileSync(path.join(S, "sdk", "templates", "status_burn_aura.vfx.json"), "utf8")), p = compileVfxFile(old, R), r = renderClip(p, R), loud = a => a.wetL.reduce((x, y) => Math.max(x, Math.abs(y)), 0);
  check(same([...bakeClipAudio(r, p, R).wetL], [...classic(r, p, R).wetL]) && loud(bakeClipAudio(r, p, R)) === 0, "an effect from before sounds as before (this aura: silent)");
  const p2 = { ...p, layers: p.layers.map(l => ({ ...l, audioRecipe: { material: "fire" } })) };
  check(loud(bakeClipAudio(r, p2, R)) > 0.05, "with one of the new sounds: that one");
} finally { stopHelper(); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 }); }
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
