/**
 * Cells of the character page (char/work.json, cells) that the skeleton must not touch.
 *   drawnWhy(dir, cell) → null: empty, or baked from the skeleton. Else whose it is (中文)
 * Also a cell whose picture is gone, as long as the big picture it was cut from is known: it can be cut again, and it was paid for.
 */
import fs from "node:fs";
import path from "node:path";

export function drawnWhy(dir, c) {
  if (!c || c.mode === "rig") return null;
  if (!(c.file && fs.existsSync(path.join(dir, c.file))) && !c.rawFile && !c.rawFiles?.length) return null;
  return c.mode === "breathe" ? "程序做的呼吸" : c.rawFile || c.rawFiles?.length || c.mode === "steps" ? "AI 画的" : "另外画的";
}
