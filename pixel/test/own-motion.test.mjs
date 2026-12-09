// node pixel/test/own-motion.test.mjs — 存成我的动作 (web/js/rig-own.js): poses become a motion script that the library takes, and the script gives nearly the same poses again,
// for every template and every motion of the library, on several figures. No server, no page.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as M from "../shared/motion.js";
import * as C from "../shared/character.js";
import { kindOf } from "../shared/bodies.js";
import { castFigure } from "./cast-figures.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const PIXEL = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-ownmotion-"));
// (a page's module: what it imports for its window is left out, /shared/ is the folder)
const file = path.join(TMP, "rig-own.mjs"), src = fs.readFileSync(path.join(PIXEL, "web/js/rig-own.js"), "utf8");
fs.writeFileSync(file, src.replace(/^import \{[^}]*\} from "\.\/util\.js";$/m, "const h = null, api = null, modal = null, toast = null;").replace(/from "\/shared\/([^"]+)"/g, (_, f) => `from ${JSON.stringify(pathToFileURL(path.join(PIXEL, "shared", f)).href)}`));
const O = await import(pathToFileURL(file).href), K = kindOf({});
await K.ready?.();
const rigOf = n => { const g = castFigure(n).f, f = C.frameFromRegion(g.rgba, g.w, g.h), J = K.guessJoints(f); return K.rigFromLabels(f, K.guessLabels(f, J), J).rig; };

for (const n of [1, 4, 17]) {
  const rig = rigOf(n), off = [], bad = [];
  const one = (name, kind, t) => {
    const r = M.cleanMotion(O.scriptFrom(rig, t.frames, { name, kind, fps: t.fps, loop: t.loop, hit: t.hit || [] }), K);
    if (!r.motion) { bad.push(`${name}: ${JSON.stringify(r).slice(0, 120)}`); return; }
    const back = M.motionFrames(rig, r.motion, {});
    if (back.frames.length !== t.frames.length || back.loop !== t.loop || back.fps !== t.fps) { bad.push(`${name}: ${back.frames.length} of ${t.frames.length} frames`); return; }
    off.push([name, O.difference(rig, t.frames, back.frames).most / rig.height]);
  };
  for (const [t, k] of [["walk", "move"], ["swing", "attack"], ["idle", "idle"], ["death", "death"]]) one(`template ${t}`, k, K.animationFor(rig, t, {}));
  for (const f of fs.readdirSync(path.join(PIXEL, "presets/motions/human"))) { const m = M.cleanMotion(JSON.parse(fs.readFileSync(path.join(PIXEL, "presets/motions/human", f), "utf8")), K).motion; one(f, m.kind, M.motionFrames(rig, m, {})); }
  off.sort((a, b) => a[1] - b[1]);
  const mid = off[off.length >> 1]?.[1] ?? 1, worst = off.at(-1) || ["", 1], pc = v => `${(v * 100).toFixed(1)} %`;
  check(!bad.length, `figure ${n}: the library takes every one of ${off.length + bad.length}, with the same frames, speed and loop${bad.length ? `: ${bad.join(" | ")}` : ""}`);
  check(mid <= 0.08, `figure ${n}: half of them are at most ${pc(mid)} of his height off at the farthest joint (worst: ${worst[0]}, ${pc(worst[1])})`);
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
