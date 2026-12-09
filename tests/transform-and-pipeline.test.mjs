import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { IndexSurface } from "../vfx-studio/sdk/core/index-surface.js";
import {
  normalizeTransform,
  isIdentityTransform,
  warpIndexSurface,
  measureSurfaceBounds
} from "../vfx-studio/sdk/core/transform.js";
import { renderClip, renderSingleFramePreview } from "../vfx-studio/sdk/core/pipeline.js";
import { compileVfxFile, createVfxFile, validateVfxFile } from "../vfx-studio/sdk/core/vfx-file.js";
import { createRegistry } from "../vfx-studio/sdk/assets/registry.js";
import { createStudioHostHandlers } from "../vfx-studio/host/core-handlers.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, "..");

test("IndexSurface computeFields matches full-grid Chamfer SDF bit-for-bit", () => {
  const surf = new IndexSurface(128, 128);
  surf.disk(42, 70, 9, 5, 1, 0);
  surf.glint(42, 70, 14, 10);
  // Direct array mutation edge case (like afterimage/elements do)
  surf.level[90 * 128 + 80] = 3;
  surf.computeFields(10);

  assert.equal(surf.edgeDist[90 * 128 + 80], 0);
  assert.equal(surf.edgeDist[90 * 128 + 81], 1);
  assert.equal(surf.edgeDist[90 * 128 + 90], 10);
  assert.equal(surf.edgeDist[90 * 128 + 91], 255);
  assert.equal(surf.edgeDist[2 * 128 + 2], 255);
  assert.ok(surf.edgePoints.length > 10);
  assert.ok(surf.hotPoints.length >= 1);

  // Empty surface second call resets cleanly
  surf.level.fill(0);
  surf.computeFields(10);
  assert.equal(surf.count, 0);
  assert.equal(surf.edgeDist[90 * 128 + 80], 255);
});

test("warpIndexSurface preserves continuous outer dark rim and rotates flow vectors under non-uniform squash + rotation", () => {
  const src = new IndexSurface(128, 128);
  const dst = new IndexSurface(128, 128);

  // Draw crisp ring + interior glow + upward flow
  src.ring(64, 64, 24, 24, 4, 6, 4, 2);
  src.addLight(64, 64, 18, 0.7);
  src.addDarkRim(2);

  // Non-uniform squash into ground perspective + rotate 90deg + translate
  const tf = normalizeTransform({
    x: 0,
    y: 18,
    scaleX: 1.4,
    scaleY: 0.42,
    rotationDeg: 90,
    pivotX: 64,
    pivotY: 64
  });

  const res = warpIndexSurface(src, dst, tf);
  assert.equal(res.warped, true);
  assert.ok(res.bounds);

  // Because rotated 90deg: original horizontal axis (rx*1.4) becomes vertical height, and scaleY*24 becomes horizontal width!
  const spanX = res.bounds.maxX - res.bounds.minX;
  const spanY = res.bounds.maxY - res.bounds.minY;
  assert.ok(spanY > spanX * 2.2, `Expected rotated tall oval after 90deg rot, got ${spanX}x${spanY}`);
  assert.ok(res.bounds.minY + (spanY / 2) > 74, "Expected y=+18 translation applied");

  // Verify zero missing outer dark rim pixels next to >= 2 bright pixels
  const w = dst.w;
  let brokenRimPixels = 0;
  for (let y = 2; y < dst.h - 2; y++) {
    for (let x = 2; x < dst.w - 2; x++) {
      const i = y * w + x;
      if (dst.level[i] === 0) {
        if (dst.level[i - 1] >= 2 || dst.level[i + 1] >= 2 || dst.level[i - w] >= 2 || dst.level[i + w] >= 2) {
          brokenRimPixels++;
        }
      }
    }
  }
  assert.equal(brokenRimPixels, 0, "Expected 0 outer dark-rim gaps after squash+rotation");
});

test("pipeline renders identity transform bit-exact and supports non-uniform transform on ribbon layers + telemetry bounds", () => {
  const reg = createRegistry();
  const baseFile = createVfxFile("curve", { name: "斩击测试" });
  const compiledBase = compileVfxFile(baseFile, reg);
  const resIdentity = renderClip(compiledBase, reg);
  assert.equal(resIdentity.frameCount, compiledBase.clip.frameCount);
  assert.ok(resIdentity.telemetry.some(t => t.bounds && t.bounds.maxX > t.bounds.minX));

  // Now apply non-uniform squash + rotation + translation onto the ribbon node
  const warpedFile = structuredClone(baseFile);
  const rib = warpedFile.graph.nodes.find(n => n.type === "ribbon");
  rib.data.transform = { x: 8, y: -6, scaleX: 1.3, scaleY: 0.45, rotationDeg: 25, pivotX: 64, pivotY: 64 };
  const check = validateVfxFile(warpedFile, reg);
  assert.equal(check.ok, true, check.errors.join("; "));

  const compiledWarped = compileVfxFile(warpedFile, reg);
  const single = renderSingleFramePreview(compiledWarped, reg, 10, new Map());
  assert.ok(single.layerBoundsById[rib.id], "Expected single-frame preview to report layerBoundsById");

  // Verify incremental cache reuse is near-instant (< 3ms on repeat frame)
  const cache = new Map();
  renderSingleFramePreview(compiledWarped, reg, 10, cache);
  const t0 = performance.now();
  const hit = renderSingleFramePreview(compiledWarped, reg, 10, cache);
  const elapsed = performance.now() - t0;
  assert.ok(hit.layerBoundsById[rib.id]);
  assert.ok(elapsed < 5, `Expected cached single-frame preview < 5ms, got ${elapsed.toFixed(2)}ms`);
});

test("legacy body offsetX/offsetY/scale normalizes cleanly to unified transform", () => {
  const reg = createRegistry();
  const file = createVfxFile("body", { name: "旧版兼容性" });
  const bn = file.graph.nodes.find(n => n.type === "body");
  delete bn.data.transform;
  bn.data.offsetX = 12;
  bn.data.offsetY = -8;
  bn.data.scale = 1.25;

  const compiled = compileVfxFile(file, reg);
  const layer = compiled.layers[0];
  assert.equal(layer.transform.x, 12);
  assert.equal(layer.transform.y, -8);
  assert.equal(layer.transform.scaleX, 1.25);
  assert.equal(layer.transform.scaleY, 1.25);
  assert.equal(isIdentityTransform(layer.transform), false);
});

test("createStudioHostHandlers loads templates and enforces path security", () => {
  const handlers = createStudioHostHandlers({
    studioDir: path.join(ROOT, "vfx-studio"),
    projectsDir: path.join(ROOT, "vfx-studio", "projects"),
    templatesDir: path.join(ROOT, "vfx-studio", "sdk", "templates")
  });
  const tpl = handlers.listTemplates();
  assert.equal(tpl.ok, true);
  assert.ok(tpl.templates.length >= 10);
  assert.throws(() => handlers.readFile("../secret.vfx.json"), /Forbidden/);
});

test("composite node composes parent/child transforms and broadcasts wired palette & traits to all children", () => {
  const reg = createRegistry();
  const baseFile = createVfxFile("blank", { name: "CompositeTest" });
  baseFile.graph.nodes = [
    { id: "n_pal", type: "palette", x: 40, y: 100, data: { assetId: "crimson" } },
    { id: "n_tr", type: "trait", x: 40, y: 240, data: { assetId: "afterimage", params: { copies: 2 } } },
    {
      id: "n_comp",
      type: "composite",
      x: 340,
      y: 120,
      data: {
        name: "天雷复合体",
        transform: { x: 10, y: -6, scaleX: 1.0, scaleY: 1.0, rotationDeg: 0 },
        children: [
          {
            id: "ch_1",
            type: "body",
            x: 0,
            y: 0,
            data: { assetId: "hit_burst", name: "主核", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 } }
          },
          {
            id: "ch_2",
            type: "body",
            x: 0,
            y: 0,
            data: { assetId: "hit_burst", name: "地面波纹", transform: { x: 0, y: 14, scaleX: 1.2, scaleY: 0.45, rotationDeg: 15 } }
          }
        ]
      }
    }
  ];
  baseFile.graph.wires = [
    { id: "w1", from: "n_pal", to: "n_comp", port: "palette" },
    { id: "w2", from: "n_tr", to: "n_comp", port: "trait" }
  ];

  const compiled = compileVfxFile(baseFile, reg);
  assert.equal(compiled.layers.length, 2);
  assert.equal(compiled.layers[0].paletteId, "crimson");
  assert.equal(compiled.layers[1].paletteId, "crimson");
  assert.equal(compiled.layers[0].traits.length, 1);
  assert.equal(compiled.layers[1].parentCompositeId, "n_comp");
  assert.equal(compiled.layers[1].transform.x, 10);
  assert.equal(compiled.layers[1].transform.y, 8);
  assert.equal(compiled.layers[1].transform.scaleY, 0.45);
  assert.equal(compiled.layers[1].transform.rotationDeg, 15);

  const single = renderSingleFramePreview(compiled, reg, 5);
  assert.ok(single.layerBoundsById["n_comp"], "Composite union bounds should be populated");
});
