import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPOSITE_CONTRACT_FORMAT,
  COMPOSITE_COORD_SPACE,
  buildSinglePartContract,
  normalizeCompositeContract,
  parseOrBuildBlueprint
} from "../vfx-studio/ai/part-splitter.mjs";
import {
  buildStaticSdkPrefix,
  compileGenerationContext
} from "../vfx-studio/ai/context-engine.mjs";
import { runSandboxTest } from "../vfx-studio/ai/generator.mjs";
import { createRegistry } from "../vfx-studio/sdk/assets/registry.js";
import { compileVfxFile } from "../vfx-studio/sdk/core/vfx-file.js";
import { renderClip } from "../vfx-studio/sdk/core/pipeline.js";

test("normalizeCompositeContract orders parts by zOrder, derives anchor transforms, and enforces single primary audio", () => {
  const contract = normalizeCompositeContract({
    name: "雷霆裂地斩",
    fps: 24,
    totalFrames: 24,
    anchors: { origin: [64, 14], impactPoint: [64, 92], groundY: 94, axisDeg: 0 },
    beats: { anticipationFrame: 2, impactFrame: 8, dissipateFrame: 22 },
    parts: [
      {
        role: "front_sparks",
        name: "前景火星",
        zOrder: 50,
        frameStart: 8,
        peakFrame: 10,
        frameEnd: 20,
        anchorRef: "impactPoint",
        isPrimaryAudio: true
      },
      {
        role: "ground_ripple",
        name: "地面波纹",
        zOrder: 10,
        frameStart: 7,
        peakFrame: 11,
        frameEnd: 23,
        anchorRef: "ground",
        isPrimaryAudio: true
      },
      {
        role: "main_bolt",
        name: "主雷柱",
        zOrder: 30,
        frameStart: 0,
        peakFrame: 8,
        frameEnd: 16,
        anchorRef: "origin",
        isPrimaryAudio: true
      }
    ]
  });

  assert.equal(contract.format, COMPOSITE_CONTRACT_FORMAT);
  assert.equal(contract.coordSpace, COMPOSITE_COORD_SPACE);
  // Sorted strictly by ascending zOrder: 10 -> 30 -> 50
  assert.deepEqual(
    contract.parts.map(p => p.role),
    ["ground_ripple", "main_bolt", "front_sparks"]
  );
  // V2.4 stage_128: defaultTransform is strictly identity (no double-offset or double-squash),
  // while absolute stage coordinates live in `spatial` and pivot anchors at spatial.center!
  for (const p of contract.parts) {
    assert.equal(p.defaultTransform.x, 0);
    assert.equal(p.defaultTransform.y, 0);
    assert.equal(p.defaultTransform.scaleX, 1);
    assert.equal(p.defaultTransform.scaleY, 1);
    assert.equal(p.defaultTransform.rotationDeg, 0);
    assert.equal(p.defaultTransform.pivotX, p.spatial.center[0]);
    assert.equal(p.defaultTransform.pivotY, p.spatial.center[1]);
  }
  assert.equal(contract.parts[0].spatial.mode, "plane");
  assert.equal(contract.parts[0].spatial.center[1], 94); // groundY=94
  assert.equal(contract.parts[1].spatial.mode, "span");
  assert.deepEqual(contract.parts[1].spatial.from, [64, 14]);
  assert.deepEqual(contract.parts[1].spatial.to, [64, 92]);
  assert.equal(contract.parts[2].spatial.center[1], 92); // impactPoint.y=92

  // Strictly ONE primary audio part across entire composite
  const primaryAudioParts = contract.parts.filter(p => p.isPrimaryAudio);
  assert.equal(primaryAudioParts.length, 1);

  // Every part has valid peakU and durationSec matching frame window
  for (const p of contract.parts) {
    assert.ok(p.frameStart <= p.peakFrame && p.peakFrame <= p.frameEnd);
    assert.ok(p.peakU >= 0.14 && p.peakU <= 0.86);
    assert.ok(p.durationSec > 0);
    assert.equal(p.fitToWindow, true);
  }
});

test("compileVfxFile & renderClip enforce zOrder layering and fitToWindow normalized timing", () => {
  // Two deterministic mock bodies:
  // - backBody writes lv=2 at (64,64) across all t
  // - frontBody writes lv=6 at (64,64) only when localT >= 0.4 * dur (and has long durationSec=2.5s!)
  const backBody = {
    id: "mock_z_back",
    type: "body",
    name: "底层测试",
    durationSec: 2.0,
    draw(surf) {
      surf.disk(64, 64, 12, 2);
      return { impact: 0.2, energy: 0.5, headX: 64, headY: 64 };
    }
  };
  const frontBody = {
    id: "mock_z_front",
    type: "body",
    name: "顶层测试",
    durationSec: 2.5,
    draw(surf, t) {
      // With fitToWindow=true over f6..f12 (span=6), f9 maps to u=0.5 -> t=1.25s >= 1.0s!
      if (t >= 1.0) {
        surf.disk(64, 64, 8, 6);
      }
      return { impact: t >= 1.0 ? 1 : 0.1, energy: 0.8, headX: 64, headY: 64 };
    }
  };

  const reg = createRegistry([], [backBody, frontBody]);
  const palRgb = reg.get("palette", "azure").rgb;
  const contract = buildSinglePartContract({ totalFrames: 18 });

  // Intentionally put higher zOrder FIRST in children array to verify zOrder sort overrides array order!
  const fileObj = {
    format: "vfx-file/1",
    id: "test_z_fit",
    name: "Z序与帧窗测试",
    elements: [],
    pipeline: "pixel",
    playback: { mode: "oneshot", frames: 18, fps: 24 },
    anchor: { type: "weapon" },
    graph: {
      nodes: [
        { id: "pal_1", type: "palette", x: 40, y: 80, data: { assetId: "azure" } },
        {
          id: "comp_1",
          type: "composite",
          x: 320,
          y: 80,
          data: {
            name: "契约复合",
            contract,
            children: [
              {
                id: "ch_front",
                type: "body",
                x: 0,
                y: 0,
                data: {
                  assetId: "mock_z_front",
                  zOrder: 50,
                  frameStart: 6,
                  frameEnd: 12,
                  fitToWindow: true
                }
              },
              {
                id: "ch_back",
                type: "body",
                x: 0,
                y: 0,
                data: {
                  assetId: "mock_z_back",
                  zOrder: 10,
                  frameStart: 0,
                  frameEnd: 17,
                  fitToWindow: true
                }
              }
            ]
          }
        }
      ],
      wires: [{ id: "w_pal", from: "pal_1", to: "comp_1", port: "palette" }]
    },
    stage: {}
  };

  const compiled = compileVfxFile(fileObj, reg);
  assert.deepEqual(
    compiled.layers.map(l => l.id),
    ["ch_back", "ch_front"]
  );

  const rendered = renderClip(compiled, reg);
  const centerOff = (64 * 128 + 64) * 4;

  // Frame 5 (before ch_front frameStart=6): only ch_back (lv=2) visible
  assert.equal(rendered.frames[5].front[centerOff], palRgb[2][0]);
  assert.equal(rendered.frames[5].front[centerOff + 1], palRgb[2][1]);

  // Frame 9 (midpoint of ch_front f6..f12 -> u=0.5 -> t=1.25s >= 1.0s): ch_front (lv=6, zOrder=50) covers ch_back!
  assert.equal(rendered.frames[9].front[centerOff], palRgb[6][0]);
  assert.equal(rendered.frames[9].front[centerOff + 1], palRgb[6][1]);

  // Frame 13 (after ch_front frameEnd=12): ch_front is cleanly off, back to lv=2!
  assert.equal(rendered.frames[13].front[centerOff], palRgb[2][0]);
});

test("context-engine aligns with ALLOWED_IMPORTS (no custom-shape.js) and injects composite contract", () => {
  const prefix = buildStaticSdkPrefix("body");
  assert.equal(prefix.includes("custom-shape.js"), false);
  assert.ok(prefix.includes("/sdk/core/math.js"));
  assert.ok(prefix.includes("addDarkRim(2)"));

  const contract = parseOrBuildBlueprint({ prompt: "天雷劈落地面激起波纹" });
  assert.ok(contract.parts.length >= 2);
  const ctx = compileGenerationContext({
    prompt: "天雷劈落地面激起波纹",
    targetKind: "body",
    contract,
    blueprintPart: contract.parts[0]
  });
  assert.ok(ctx.contextPrompt.includes("<composite_contract"));
  assert.ok(ctx.contextPrompt.includes(`zOrder=${contract.parts[0].zOrder}`));
  assert.ok(ctx.contextPrompt.includes(`peakU=${contract.parts[0].peakU}`));
  assert.ok(ctx.contextPrompt.includes("同组兄弟部件秩序"));
});

test("sandbox-worker enforces contracted peakU burst gate for composite sub-parts", async () => {
  const goodSubPart = `
import { clamp } from "/sdk/core/math.js";
export default {
  id: "good_sub",
  type: "body",
  name: "契合峰值子部件",
  durationSec: 0.6,
  draw(surf, t) {
    const u = clamp(t / 0.6);
    const r = 6 + Math.sin(u * Math.PI) * 18;
    surf.disk(64, 64, r, 4);
    surf.disk(64, 64, Math.max(2, r * 0.45), 6);
    surf.addDarkRim(2);
    return { impact: u > 0.3 ? 0.9 : 0.2, energy: 1, headX: 64, headY: 64 };
  }
};`;

  const missedPeakSubPart = `
import { clamp } from "/sdk/core/math.js";
export default {
  id: "bad_sub",
  type: "body",
  name: "错峰子部件",
  durationSec: 0.6,
  draw(surf, t) {
    const u = clamp(t / 0.6);
    // Draws only at very end (u > 0.72), completely missing contracted peakU=0.35!
    if (u > 0.72) {
      const r = 14 + (u - 0.72) * 30;
      surf.disk(64, 64, r, 4);
      surf.disk(64, 64, r * 0.5, 6);
      surf.addDarkRim(2);
    }
    return { impact: 0.2, energy: 0.5, headX: 64, headY: 64 };
  }
};`;

  const okRes = await runSandboxTest(goodSubPart, "body", 2500, false, null, { peakU: 0.4, isSubPart: true, role: "core" });
  assert.equal(okRes.ok, true);

  const failRes = await runSandboxTest(missedPeakSubPart, "body", 2500, false, null, { peakU: 0.35, isSubPart: true, role: "core" });
  assert.equal(failRes.ok, false);
  assert.ok(String(failRes.error || "").includes("missed contracted peak frame"));
});

test("sandbox-worker enforces stage_128 spatial alignment gate for point/plane and span parts and reports pixel centroid", async () => {
  // Part drawn at (64, 64) when contract demands ground plane at (64, 96) -> MUST FAIL SPATIAL_MISMATCH
  const centeredGroundMisplaced = `
import { clamp } from "/sdk/core/math.js";
export default {
  id: "misplaced_ground",
  type: "body",
  name: "跑偏地面波纹",
  durationSec: 0.6,
  draw(surf, t) {
    const u = clamp(t / 0.6);
    const rx = 12 + u * 26;
    surf.ring(64, 64, rx, 3, 5);
    surf.disk(64, 64, 6, 6);
    surf.addDarkRim(2);
    return { impact: 0.8, energy: 0.9, headX: 64, headY: 64 };
  }
};`;

  const alignedGroundPlane = `
import { clamp } from "/sdk/core/math.js";
export default {
  id: "aligned_ground",
  type: "body",
  name: "精准地面波纹",
  durationSec: 0.6,
  draw(surf, t) {
    const u = clamp(t / 0.6);
    const rx = 14 + u * 28;
    const ry = rx * 0.42;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const x = 64 + Math.cos(a) * rx;
      const y = 96 + Math.sin(a) * ry;
      surf.disk(x, y, 2.2, i % 3 === 0 ? 6 : 4);
    }
    surf.disk(64, 96, 5, 6);
    surf.addDarkRim(2);
    return { impact: 0.8, energy: 0.9, headX: 64, headY: 96 };
  }
};`;

  const groundSpatial = {
    mode: "plane",
    center: [64, 96],
    bounds: [14, 74, 114, 118],
    aspectRatio: 0.42
  };

  const badGround = await runSandboxTest(centeredGroundMisplaced, "body", 2500, false, null, {
    peakU: 0.4,
    isSubPart: true,
    role: "ground_ripple",
    spatial: groundSpatial
  });
  assert.equal(badGround.ok, false);
  assert.ok(String(badGround.error || "").includes("SPATIAL_MISMATCH"));

  const okGround = await runSandboxTest(alignedGroundPlane, "body", 2500, false, null, {
    peakU: 0.4,
    isSubPart: true,
    role: "ground_ripple",
    spatial: groundSpatial
  });
  assert.equal(okGround.ok, true);
  assert.ok(Array.isArray(okGround.meta?.spatialMetrics?.centroid));
  assert.ok(Math.abs(okGround.meta.spatialMetrics.centroid[1] - 96) <= 8);

  // Spanning bolt from [64,10] to [64,92]: check both aligned and truncated bolts
  const alignedBolt = `
import { clamp, lerp } from "/sdk/core/math.js";
export default {
  id: "aligned_bolt",
  type: "body",
  name: "精准落雷",
  durationSec: 0.6,
  draw(surf, t) {
    const u = clamp(t / 0.6);
    const botY = lerp(24, 92, Math.min(1, u * 2.5));
    surf.quadRibbon([64, 10], [60, (10 + botY) * 0.5], [64, botY], 5, 6, 4, 3, 5, 6, 0, 1);
    surf.glint(64, botY, 6, 6);
    surf.addDarkRim(2);
    return { impact: u > 0.3 ? 0.95 : 0.3, energy: 1, headX: 64, headY: botY };
  }
};`;

  const okBolt = await runSandboxTest(alignedBolt, "body", 2500, false, null, {
    peakU: 0.4,
    isSubPart: true,
    role: "main_bolt",
    spatial: { mode: "span", center: [64, 51], from: [64, 10], to: [64, 92], bounds: [32, 6, 96, 96] }
  });
  assert.equal(okBolt.ok, true);
});
