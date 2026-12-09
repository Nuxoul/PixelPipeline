import test from "node:test";
import assert from "node:assert/strict";
import { compileVfxFile, createVfxFile, normalizeStageSize } from "../vfx-studio/sdk/core/vfx-file.js";
import { createRegistry } from "../vfx-studio/sdk/assets/registry.js";
import { renderClip, renderSingleFramePreview } from "../vfx-studio/sdk/core/pipeline.js";
import {
  buildExportPreviewFrameRgba,
  buildSpriteSheetRgba,
  computeClipUnionBounds,
  resolveSpriteExportPlan
} from "../vfx-studio/sdk/core/sprite-export.js";
import { parseOrBuildBlueprint } from "../vfx-studio/ai/part-splitter.mjs";
import { buildContractPlannerSystemPrefix, compileGenerationContext } from "../vfx-studio/ai/context-engine.mjs";
import { runSandboxTest } from "../vfx-studio/ai/generator.mjs";

test("dynamic non-square WxH stage centers legacy 128x128 bodies without 128px clipping and supports native tall bodies", () => {
  assert.deepEqual(normalizeStageSize({ width: 129, height: 385 }), { width: 130, height: 386 });
  assert.deepEqual(normalizeStageSize({ width: 10, height: 999 }), { width: 32, height: 512 });

  const legacyBody = {
    id: "test_legacy_128",
    type: "body",
    name: "旧128体",
    durationSec: 0.8,
    draw(surf) {
      surf.disk(64, 64, 48, 5);
      surf.addDarkRim(2);
      return { impact: 1, energy: 1, headX: 64, headY: 64 };
    }
  };
  const nativeTallBody = {
    id: "test_tall_128x384",
    type: "body",
    name: "原生超长竖体",
    stageWidth: 128,
    stageHeight: 384,
    durationSec: 0.8,
    draw(surf) {
      surf.poly([[52, 16], [76, 16], [76, 368], [52, 368]], 5);
      surf.addDarkRim(2);
      return { impact: 1, energy: 1, headX: 64, headY: 360 };
    }
  };
  const reg = createRegistry([], [legacyBody, nativeTallBody]);

  // 1. Legacy 128x128 body inside 128x384 stage stretched vertically (scaleY=2.4) must span well beyond 128px!
  const fLegacy = createVfxFile("blank", { name: "超长竖画布", stage: { width: 128, height: 384 }, playback: { mode: "oneshot", frames: 6, fps: 24 } });
  fLegacy.graph.nodes.push({
    id: "n1",
    type: "body",
    x: 40,
    y: 40,
    bypass: false,
    data: {
      assetId: "test_legacy_128",
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 2.4, rotationDeg: 0, pivotX: 64, pivotY: 64, flipX: false, flipY: false }
    }
  });
  const compiledLegacy = compileVfxFile(fLegacy, reg);
  assert.deepEqual(compiledLegacy.stage, { width: 128, height: 384 });
  const clipLegacy = renderClip(compiledLegacy, reg);
  assert.equal(clipLegacy.width, 128);
  assert.equal(clipLegacy.height, 384);
  assert.equal(clipLegacy.frames[2].front.length, 128 * 384 * 4);
  const boundsLegacy = computeClipUnionBounds(clipLegacy.frames, 128, 384);
  assert.ok(boundsLegacy.minY < 90, `Stretched legacy body should reach above y=90 (got ${boundsLegacy.minY})`);
  assert.ok(boundsLegacy.maxY > 290, `Stretched legacy body should reach below y=290 without 128px clip (got ${boundsLegacy.maxY})`);

  // 2. Native 128x384 body draws directly from y=16..368 at 1:1 resolution
  const fTall = createVfxFile("blank", { name: "原生竖柱", stage: { width: 128, height: 384 }, playback: { mode: "oneshot", frames: 6, fps: 24 } });
  fTall.graph.nodes.push({ id: "n2", type: "body", x: 40, y: 40, bypass: false, data: { assetId: "test_tall_128x384" } });
  const compiledTall = compileVfxFile(fTall, reg);
  const single = renderSingleFramePreview(compiledTall, reg, 2);
  assert.equal(single.width, 128);
  assert.equal(single.height, 384);
  const boundsTall = computeClipUnionBounds([single], 128, 384);
  assert.ok(boundsTall.minY <= 18 && boundsTall.maxY >= 365, `Native tall body must span full 384px height (got ${boundsTall.minY}..${boundsTall.maxY})`);
});

test("sprite-export engine supports no-crop default, union auto-trim, manual crop, grid/strip layouts, sheet sizing, POT, and nearest/bilinear", () => {
  const W = 64, H = 128, N = 6;
  const frames = Array.from({ length: N }, (_, f) => {
    const front = new Uint8ClampedArray(W * H * 4);
    const back = new Uint8ClampedArray(W * H * 4);
    // Paint a small 16x40 sprite centered around x=24..39, y=(20+f*4)..(59+f*4)
    const y0 = 20 + f * 4;
    for (let y = y0; y < y0 + 40; y++) {
      for (let x = 24; x < 40; x++) {
        const o = (y * W + x) * 4;
        front[o] = 255; front[o + 1] = 180; front[o + 2] = 40; front[o + 3] = 255;
      }
    }
    return { front, back };
  });

  const union = computeClipUnionBounds(frames, W, H);
  assert.equal(union.minX, 24);
  assert.equal(union.maxX, 39);
  assert.equal(union.minY, 20);
  assert.equal(union.maxY, 79); // 20 + 5*4 + 39 = 79

  // 1. Default cropMode="none", horizontal strip
  const pDefault = resolveSpriteExportPlan({ cropMode: "none", frameW: W, frameH: H, layout: "horizontal" }, { srcWidth: W, srcHeight: H, frameCount: N, unionBounds: union });
  assert.deepEqual(pDefault.cropRect, { x: 0, y: 0, w: 64, h: 128 });
  assert.equal(pDefault.sheetW, 64 * 6);
  assert.equal(pDefault.sheetH, 128);

  // 2. Auto-trim with 4px padding + 3x2 grid + 2px spacing + POT alignment
  const pAutoGrid = resolveSpriteExportPlan(
    { cropMode: "auto", cropPadding: 4, sizeMode: "frame", frameW: 64, frameH: 128, layout: "grid", gridCols: 3, spacing: 2, potAlign: true, resample: "nearest" },
    { srcWidth: W, srcHeight: H, frameCount: N, unionBounds: union }
  );
  assert.deepEqual(pAutoGrid.cropRect, { x: 20, y: 16, w: 24, h: 68 });
  assert.equal(pAutoGrid.cols, 3);
  assert.equal(pAutoGrid.rows, 2);
  assert.equal(pAutoGrid.contentW, 3 * 64 + 2 * 2); // 196
  assert.equal(pAutoGrid.contentH, 2 * 128 + 2);    // 258
  assert.equal(pAutoGrid.sheetW, 256); // next POT >= 196
  assert.equal(pAutoGrid.sheetH, 512); // next POT >= 258

  // 3. Sheet-driven sizing back-calculates per-frame W x H
  const pSheet = resolveSpriteExportPlan(
    { cropMode: "none", sizeMode: "sheet", sheetTargetW: 384, sheetTargetH: 512, lockAspect: true, layout: "grid", gridCols: 3 },
    { srcWidth: 64, srcHeight: 128, frameCount: 6, unionBounds: union }
  );
  assert.equal(pSheet.frameW, 128);
  assert.equal(pSheet.frameH, 256);

  // 4. Nearest vs Bilinear pixel rendering produces valid non-empty buffers
  const sheetNearest = buildSpriteSheetRgba(frames, W, H, pAutoGrid);
  assert.equal(sheetNearest.length, pAutoGrid.sheetW * pAutoGrid.sheetH * 4);
  let litNearest = 0;
  for (let i = 3; i < sheetNearest.length; i += 4) if (sheetNearest[i] === 255) litNearest++;
  assert.ok(litNearest > 500, `Expected crisp opaque pixels in nearest sheet, got ${litNearest}`);

  const pBilinear = { ...pAutoGrid, resample: "bilinear" };
  const prevBilinear = buildExportPreviewFrameRgba(frames[0], W, H, pBilinear);
  assert.equal(prevBilinear.length, pBilinear.frameW * pBilinear.frameH * 4);
  let litBilinear = 0;
  for (let i = 3; i < prevBilinear.length; i += 4) if (prevBilinear[i] > 10) litBilinear++;
  assert.ok(litBilinear > 100, `Expected visible pixels in bilinear preview, got ${litBilinear}`);
});

test("AI planner, context engine, and sandbox natively adapt to tall 128x384 stageSize", async () => {
  const sysPrefix = buildContractPlannerSystemPrefix({ width: 128, height: 384 });
  assert.ok(sysPrefix.includes("128x384") && sysPrefix.includes("stage_128x384"));
  assert.ok(sysPrefix.includes("竖长矩形画布"));

  const bp = parseOrBuildBlueprint({
    rawText: "",
    prompt: "天雷从天空劈下激起地面冲击波",
    stageSize: { width: 128, height: 384 }
  });
  assert.equal(bp.coordSpace, "stage_128x384");
  assert.deepEqual(bp.stage, { width: 128, height: 384 });
  assert.ok(bp.anchors.groundY >= 240, `Tall 128x384 contract groundY should scale down to bottom region (got ${bp.anchors.groundY})`);

  const ctx = compileGenerationContext({
    prompt: "天降圣光柱",
    targetKind: "body",
    stageSize: { width: 128, height: 384 },
    contract: bp,
    blueprintPart: bp.parts[1]
  });
  assert.ok(ctx.taskHeader.includes("128×384"));
  assert.ok(ctx.taskHeader.includes("stageWidth: 128, stageHeight: 384"));

  // Sandbox must validate native 128x384 tall pillar drawing across y=20..360
  const tallCode = `
    export default {
      id: "ai_tall_pillar",
      type: "body",
      name: "超长天罚光柱",
      stageWidth: 128,
      stageHeight: 384,
      durationSec: 1.0,
      draw(surf, t) {
        const u = Math.min(1, t / 1.0);
        const halfW = Math.max(4, 18 * Math.sin(u * Math.PI));
        const yBot = 24 + u * 336;
        surf.poly([[64 - halfW, 18], [64 + halfW, 18], [64 + halfW, yBot], [64 - halfW, yBot]], (x) => {
          const d = Math.abs(x - 64) / Math.max(1, halfW);
          return d < 0.35 ? 6 : d < 0.7 ? 4 : 2;
        });
        surf.addDarkRim(2);
        return { impact: u > 0.3 && u < 0.7 ? 1 : 0.2, energy: 1 - u, headX: 64, headY: yBot };
      }
    };
  `;
  const sb = await runSandboxTest(tallCode, "body", 2500, false, null, { stageWidth: 128, stageHeight: 384 });
  assert.equal(sb.ok, true, sb.error);
  assert.ok(sb.meta.spatialMetrics.bounds[3] >= 280, `Sandbox must measure full tall Y bounds (got ${sb.meta.spatialMetrics.bounds})`);
});
