// node pixel/test/seer.test.mjs — the numbers of the net are loaded late; without them (or with a broken file) the old rules still make a cut and it is said
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url"; import { execFileSync } from "node:child_process";
import { castFigure, castScore } from "./cast-figures.mjs"; import * as S from "../shared/slice.js"; import { awake, SEER_JOINTS, unpack } from "../shared/seer.js"; import { bodyTypeOf } from "../shared/bodies.js"; import { pack, flat } from "../tools/seer/pack.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const here = new URL(import.meta.url), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seer-")), slice = new URL("../shared/slice.js", here).href, cast = new URL("./cast-figures.mjs", here).href;

check(!awake(), "没切之前不加载那几百 KB");
await S.ready(); await S.ready();
check(awake() && !S.cutNote() && S.cutVersion() === S.CUT_VERSION, "要切的时候加载，没有提示");
const { WEIGHTS, BODY } = await import("../shared/seer-weights.js"), g = castFigure(7001), a = S.guessLabels(g.f), again = S.guessLabels({ ...g.f, rgba: g.f.rgba.slice() });
check(a.every((v, i) => v === again[i]) && Object.keys(S.guessJoints(g.f)).length === S.SLICE_JOINTS.length && SEER_JOINTS.every(id => S.SLICE_JOINTS.some(j => j.id === id)), "同一张图每次都分得一样，关节点齐全");
check(pack(flat(WEIGHTS)).includes(WEIGHTS) && BODY.type === "human" && bodyTypeOf({}) === "human" && String(BODY.parts) === String(S.SLICE_PARTS.map(p => p.id).filter(id => !/^foot_/.test(id))), "解开再打包还是那份数据，写着是给人用的；没写体型的骨骼就是人");

// what happens to somebody whose file is gone, cut short, or full of rubbish (each in its own process)
for (const [name, text] of [["没有文件", null], ["文件缺了一半", `export const BODY = ${JSON.stringify(BODY)}; export const WEIGHTS = ${JSON.stringify(WEIGHTS.slice(0, 1000))};`], ["不是数据", `export const BODY = ${JSON.stringify(BODY)}; export const WEIGHTS = "***";`], ["给别的体型练的", `export const BODY = { type: "spider", parts: [], joints: [] }; export const WEIGHTS = ${JSON.stringify(WEIGHTS)};`], ["语法坏了", "export const WEIGHTS = "]]) {
  const file = path.join(tmp, `w${fs.readdirSync(tmp).length}.mjs`);
  if (text !== null) fs.writeFileSync(file, text); else fs.writeFileSync(path.join(tmp, "x"), "");
  const run = `console.error = () => {}; const S = await import(${JSON.stringify(slice)}), { castFigure } = await import(${JSON.stringify(cast)}); await S.ready(${JSON.stringify(pathToFileURL(text === null ? path.join(tmp, "none.mjs") : file).href)});
    const g = castFigure(7001, { kind: "person", shield: false, holds: null, cape: false, back: null, lower: "none", H: 60 }), J = S.guessJoints(g.f), l = S.guessLabels(g.f, J), r = S.rigFromLabels(g.f, l, J);
    console.log(JSON.stringify({ note: S.cutNote(), v: S.cutVersion(), parts: r.rig?.parts.length, match: r.report.match, gaps: l.some((v, i) => !v && g.f.rgba[i * 4 + 3] >= 128) }));`;
  let o; try { o = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", run], { encoding: "utf8" })); } catch (e) { o = { err: String(e.message).slice(0, 200) }; }
  check(o.v === 2 && /老办法/.test(o.note || "") && o.parts >= 6 && o.match === 1 && !o.gaps, `${name}：照老办法切出来了，并且说了（${JSON.stringify(o)}）`);
}
// the net loaded but the old rules are kept as a whole: a weights file with other numbers is no reason to fall over
check(Boolean(unpack(WEIGHTS).out) && castScore(g, a).all > 0.8, "现在装的这份数据能用");
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
