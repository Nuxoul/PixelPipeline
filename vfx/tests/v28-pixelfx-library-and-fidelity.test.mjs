import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IndexSurface } from "../vfx-studio/sdk/core/index-surface.js";
import { composeSurface } from "../vfx-studio/sdk/core/compositor.js";
import { warpIndexSurface } from "../vfx-studio/sdk/core/transform.js";
import { hexToRgb } from "../vfx-studio/sdk/core/math.js";
import PALETTES from "../vfx-studio/sdk/assets/palettes/index.js";
import {
  B,
  P,
  PF,
  SimBits,
  SimParticles,
  createRng,
  drawBolt,
  drawCrescentSmear,
  drawCrystalSpike,
  drawFlare8,
  drawPixelSword,
  drawSparkle,
  drawTiltedBand,
  generateBolt,
  stepDeterministic
} from "../vfx-studio/sdk/core/pixelfx-kit.js";
import { CARD_THEME_CATEGORIES, createCardStore } from "../vfx-studio/ai/card-store.mjs";
import { compileGenerationContext, resolveFidelityProfile } from "../vfx-studio/ai/context-engine.mjs";
import { bindCardsToContractParts } from "../vfx-studio/ai/part-splitter.mjs";

test("IndexSurface hybrid pixel core supports Bayer dot(), putOverwrite(), softDisc(), and soft-layer transform", () => {
  const surf = new IndexSurface(64, 64);

  // 1. Bayer dot() density scaling
  for (let y = 4; y < 20; y++) {
    for (let x = 4; x < 20; x++) {
      surf.dot(x, y, 5, 0.5);
    }
  }
  let litHalf = 0;
  for (let y = 4; y < 20; y++) {
    for (let x = 4; x < 20; x++) {
      if (surf.level[y * surf.w + x] === 5) litHalf++;
    }
  }
  assert.equal(litHalf, 128, "50% Bayer dither over 16x16 grid must light exactly 128 pixels");

  // 2. putOverwrite() allows dark core over bright interior
  surf.disk(32, 32, 8, 6);
  assert.equal(surf.level[32 * 64 + 32], 6);
  surf.putOverwrite(32, 32, 1);
  assert.equal(surf.level[32 * 64 + 32], 1, "putOverwrite must carve dark core over level 6");

  // 3. Soft translucent vapour channel composites behind hard opaque pixels
  surf.softDisc(32, 32, 14, 4, 0.45);
  assert.equal(surf.hasSoftDirty(), true);
  const firePal = PALETTES.find(p => p.id === "elem_fire") || PALETTES[0];
  const palRgb = [firePal.colors.map(hexToRgb)];
  const front = new Uint8ClampedArray(64 * 64 * 4);
  const back = new Uint8ClampedArray(64 * 64 * 4);
  composeSurface(surf, palRgb, front, back, 0);
  const hardAlpha = front[(32 * 64 + 32) * 4 + 3];
  const softRingAlpha = front[(32 * 64 + 43) * 4 + 3];
  assert.equal(hardAlpha, 255, "Hard pixel core must remain 100% opaque");
  assert.ok(softRingAlpha > 20 && softRingAlpha < 240, `Soft translucent ring must have partial alpha (got ${softRingAlpha})`);

  // 4. warpIndexSurface preserves soft translucent layer across scale/translation
  const warped = new IndexSurface(64, 64);
  warpIndexSurface(surf, warped, { x: 4, y: -2, scaleX: 1.15, scaleY: 0.9, rotationDeg: 10 });
  assert.equal(warped.hasSoftDirty(), true);
  let softCount = 0;
  for (let i = 0; i < warped.softAlpha.length; i++) {
    if (warped.softAlpha[i] > 0) softCount++;
  }
  assert.ok(softCount > 40, `Warped surface must retain soft pixels (got ${softCount})`);
});

test("pixelfx-kit procedural primitives and deterministic physics simulators produce crisp reproducible frames", () => {
  const s = new IndexSurface(128, 128);
  const rng = createRng(2801);

  drawCrescentSmear(s, { cx: 64, cy: 64, radius: 42, sy: 0.45, rot: -0.3, a0: -2.4, a1: 0.5, width: 12 });
  const bolt = generateBolt(rng, 64, 10, 64, 110, { jag: 0.18, depth: 4 });
  drawBolt(s, bolt, 4, 6, 4, 1, 0.35);
  drawCrystalSpike(s, 30, 102, 26, 9, -0.1, 1);
  drawTiltedBand(s, 64, 100, 32, 0.3, 4, 0.9);
  drawSparkle(s, 96, 32, 10, 6, 5, 0.5);
  drawFlare8(s, 96, 88, 18, 0.9);
  drawPixelSword(s, 64, 60, 0, 1.0, { bladeLen: 44, bladeW: 5, hiltW: 12 });
  s.addDarkRim(2);

  let nonEmpty = 0;
  const levels = new Set();
  for (let i = 0; i < s.level.length; i++) {
    if (s.level[i] > 0) {
      nonEmpty++;
      levels.add(s.level[i]);
    }
  }
  assert.ok(nonEmpty > 400, `Expected rich combined coverage, got ${nonEmpty}`);
  assert.ok(levels.size >= 4, `Expected multi-tone ramp, got ${levels.size} levels`);

  // Deterministic stepping test: jumping forward & backward yields bit-identical output
  const factory = () => {
    const R = createRng(9911);
    const ps = new SimParticles({ rng: R, ground: () => 100 });
    const bits = new SimBits({ ground: () => 100 });
    let fired = false;
    return {
      ps,
      bits,
      update(dt) {
        if (!fired) {
          fired = true;
          for (let i = 0; i < 8; i++) {
            ps.spawn(P.FIRE, 64, 64, R.range(-60, 60), R.range(-80, -20), 0.6, 5, 4, 0, PF.SMOKES);
            bits.add({ kind: B.CHUNK, x: 64, y: 64, vx: R.range(-70, 70), vy: -120, life: 0.7, lv: 4 });
          }
        }
        ps.update(dt);
        bits.update(dt);
      }
    };
  };

  const renderAt = (t) => {
    const out = new IndexSurface(128, 128);
    const sim = stepDeterministic("v28_test_det", factory, t);
    sim.ps.draw(out, "back");
    sim.bits.draw(out);
    sim.ps.draw(out, "front");
    return out;
  };
  const f1 = renderAt(0.32);
  renderAt(0.75); // scrub ahead
  const f2 = renderAt(0.32); // scrub back
  assert.deepEqual(f1.level, f2.level, "stepDeterministic hard layer must be bit-identical on scrub back");
  assert.deepEqual(f1.softAlpha, f2.softAlpha, "stepDeterministic soft layer must be bit-identical on scrub back");
});

test("60 built-in pixelfx reference cards cover all 10 themes, 4 phases, and preserve all 14 legacy triggers", () => {
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_v28_lib_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const list = store.listCards();
    assert.ok(list.length >= 60, `Expected >= 60 built-in cards, got ${list.length}`);

    const themeCounts = {};
    const phaseCounts = {};
    for (const c of list) {
      assert.ok(CARD_THEME_CATEGORIES.includes(c.themeCategory), `Invalid themeCategory ${c.themeCategory} on ${c.id}`);
      themeCounts[c.themeCategory] = (themeCounts[c.themeCategory] || 0) + 1;
      phaseCounts[c.phase] = (phaseCounts[c.phase] || 0) + 1;
    }

    for (const theme of CARD_THEME_CATEGORIES) {
      assert.ok((themeCounts[theme] || 0) >= 4, `Theme ${theme} has too few cards: ${themeCounts[theme] || 0}`);
    }
    for (const phase of ["anticipation", "process", "dissipation", "composite"]) {
      assert.ok((phaseCounts[phase] || 0) >= 4, `Phase ${phase} has too few cards: ${phaseCounts[phase] || 0}`);
    }

    // All 14 legacy IDs & core Chinese triggers must remain accessible
    const legacyChecks = [
      ["sword", "剑"],
      ["fist", "拳"],
      ["shockwave", "气浪"],
      ["lightning_strike", "雷落"],
      ["magic_circle", "法阵"],
      ["crescent_slash", "月牙"],
      ["charge_implosion", "聚气"],
      ["blade_draw_glint", "拔刀"],
      ["rune_lock_telegraph", "锁敌"],
      ["ember_dissolve_plume", "灰烬"],
      ["rift_shatter_fade", "裂隙"],
      ["crimson_cross_finale", "三段绝杀"],
      ["holy_pillar", "圣光柱"],
      ["flame_pillar", "烈焰柱"]
    ];
    for (const [id, trig] of legacyChecks) {
      const card = store.getCard(id);
      assert.ok(card, `Legacy card ${id} missing`);
      assert.ok(card.triggers.includes(trig), `Legacy card ${id} missing trigger @${trig}`);
    }
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("4D referenceFidelity slider governs temperature, L1/L2 depth, auto-matching, and part binding", () => {
  const low = resolveFidelityProfile(15);
  const mid = resolveFidelityProfile(70);
  const high = resolveFidelityProfile(95);

  assert.equal(low.tier, "creative");
  assert.equal(mid.tier, "balanced");
  assert.equal(high.tier, "strict");
  assert.ok(low.temperature > mid.temperature && mid.temperature > high.temperature, "Temperature must decrease monotonically");
  assert.equal(low.autoMatchLimit, 0);
  assert.equal(low.explicitCardLevel, "L1");
  assert.equal(low.enforceHelperGate, 0);
  assert.equal(high.explicitCardLevel, "L2");
  assert.equal(high.lockTopology, true);
  assert.equal(high.enforceHelperGate, 2);

  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_v28_fid_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });

    // Implicit prompt (no @mention): creative=15 should NOT auto-bind implicit cards; strict=95 should match
    const ctxCreativeImplicit = compileGenerationContext({
      prompt: "雷电从天空劈下",
      targetKind: "body",
      referenceFidelity: 15,
      cardStore: store
    });
    assert.equal(ctxCreativeImplicit.matchedCards.length, 0, "Creative mode must disable implicit auto-card matching");

    const ctxStrictImplicit = compileGenerationContext({
      prompt: "雷电从天空劈下",
      targetKind: "body",
      referenceFidelity: 95,
      cardStore: store
    });
    assert.ok(ctxStrictImplicit.matchedCards.length >= 1, "Strict mode must auto-match relevant cards");

    // Explicit @mention with boundCardId: creative=15 uses L1 inspiration; strict=95 uses full strict_clone source
    const ctxCreativeBound = compileGenerationContext({
      prompt: "寒冰月牙斩 @月牙",
      targetKind: "body",
      boundCardId: "crescent_slash",
      referenceFidelity: 15,
      cardStore: store
    });
    assert.ok(ctxCreativeBound.cardKnowledgeBlock.includes("<reference_card_inspiration"));
    assert.ok(!ctxCreativeBound.cardKnowledgeBlock.includes("drawCrescentSmear("), "Creative mode should NOT force verbatim L2 source cloning");

    const ctxStrictBound = compileGenerationContext({
      prompt: "寒冰月牙斩 @月牙",
      targetKind: "body",
      boundCardId: "crescent_slash",
      referenceFidelity: 95,
      cardStore: store
    });
    assert.ok(ctxStrictBound.cardKnowledgeBlock.includes("<reference_card_inheritance"));
    assert.ok(ctxStrictBound.cardKnowledgeBlock.includes("严格复刻"));
    assert.ok(ctxStrictBound.cardKnowledgeBlock.includes("drawCrescentSmear"), "Strict mode must inject full verbatim L2 source");

    // bindCardsToContractParts suppresses implicit matches at low fidelity while preserving explicit @cards
    const parts = [{ role: "main_slash", name: "斩击", frameStart: 4, peakFrame: 8, frameEnd: 16 }];
    const implicitOnly = [{ id: "crescent_slash", explicit: false }];
    const boundLow = bindCardsToContractParts(parts, { impactFrame: 8 }, implicitOnly, id => store.getCard(id), { referenceFidelity: 15 });
    assert.equal(boundLow[0].sourceCardId || null, null, "Creative mode must not bind implicit cards to parts");

    const boundHigh = bindCardsToContractParts(parts, { impactFrame: 8 }, implicitOnly, id => store.getCard(id), { referenceFidelity: 95 });
    assert.equal(boundHigh[0].sourceCardId, "crescent_slash", "Strict mode must bind high-scoring implicit cards to parts");
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});
