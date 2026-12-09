import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCardStore } from "../vfx-studio/ai/card-store.mjs";
import { adaptPixelfxSkill } from "../vfx-studio/ai/adapters/pixelfx-adapter.mjs";
import { buildStaticSdkPrefix, compileGenerationContext } from "../vfx-studio/ai/context-engine.mjs";
import { parseOrBuildBlueprint, splitBodySourceIntoParts } from "../vfx-studio/ai/part-splitter.mjs";

test("built-in starter cards load cleanly with L0/L1/L2 knowledge", () => {
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_cards_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const list = store.listCards();
    assert.ok(list.length >= 6);
    const ids = new Set(list.map(c => c.id));
    for (const req of ["sword", "fist", "shockwave", "lightning_strike", "magic_circle", "crescent_slash"]) {
      assert.ok(ids.has(req), `Missing built-in card ${req}`);
    }
    const strike = store.getCard("lightning_strike");
    assert.ok(strike.designCot.includes("generateBolt") || strike.designCot.includes("lightning-strike"));
    assert.ok(strike.topology?.parts?.length >= 3);
    assert.ok(strike.srcFiles["reference.js"].includes("drawBolt") || strike.srcFiles["reference.js"].includes("generateBolt"));
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("card ecosystem supports save, portable bundle export/import, and creator Markdown ingestion", () => {
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_cards_io_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const saved = store.saveCard({
      name: "苍炎破",
      triggers: ["苍炎", "flame_break"],
      summary: "用户保存的双段焰爆卡片",
      selectionNodes: [
        { type: "body", data: { name: "焰核", role: "core", transform: { x: 0, y: -4, scaleX: 1, scaleY: 1, rotationDeg: 0 } } }
      ],
      bodySource: "export default { draw(surf, t) { surf.disc(64, 64, 5, 6); } };"
    });
    assert.equal(saved.sourceType, "user");
    assert.ok(saved.topology.parts.length === 1);

    // Export and import into another isolated card store
    const bundle = store.exportCardBundle(saved.id);
    assert.equal(bundle.format, "vfx-card-bundle/1");

    const tmpCards2 = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_cards_io2_"));
    try {
      const store2 = createCardStore({ userCardsDir: tmpCards2 });
      const reimported = store2.importCardFromPackage(bundle);
      assert.equal(reimported.name, "苍炎破");
      assert.ok(reimported.srcFiles["reference.js"].includes("surf.disc"));

      // Creator Markdown ingestion
      const mdCard = store2.importCardFromPackage(
        "# 幽冥斩弧 @幽冥斩\n- 先压低暗底再爆出 L6 刀尖。\n```js\nexport default { draw(s,t){ s.disc(64,64,4,6); } };\n```"
      );
      assert.equal(mdCard.sourceType, "markdown");
      assert.ok(mdCard.triggers.includes("幽冥斩"));
      assert.ok(Object.keys(mdCard.srcFiles).length >= 1);
    } finally {
      fs.rmSync(tmpCards2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("pixelfx adapter strips foreign APIs behind API-Firewall and persists valid card", () => {
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_pfx_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const adapted = adaptPixelfxSkill({
      name: "PixelFX Electric Pulse",
      triggers: ["脉冲电", "pfx_pulse"],
      code: `
        const ctx = canvas.getContext("2d");
        function tick() {
          ctx.arc(64, 64, 20, 0, Math.PI * 2);
          ctx.fillRect(0, 0, 128, 128);
          requestAnimationFrame(tick);
        }
      `,
      markdown: "# Electric Pulse\nRadial sin/cos burst with easeOut timing.",
      cardStore: store
    });
    assert.equal(adapted.sourceType, "pixelfx");
    assert.ok(adapted.designCot.includes("API 防火墙映射表"));
    assert.ok(adapted.srcFiles["reference.js"].includes("[FIREWALL:ctx.arc]"));
    assert.ok(adapted.srcFiles["reference.js"].includes("export const pixelfxAdaptedReference"));
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("context-engine keeps KV-cache static prefix identical and enforces Priompt budget + L2->L1->L0 degradation", () => {
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_ctx_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const p1 = buildStaticSdkPrefix("body");
    const p2 = buildStaticSdkPrefix("body");
    assert.equal(p1, p2);

    const resWide = compileGenerationContext({
      prompt: "@雷落 @气浪 天空劈下多段闪电并在地面激发压扁波纹",
      targetKind: "body",
      budget: 4200,
      cardStore: store
    });
    assert.ok(resWide.matchedCards.some(c => c.id === "lightning_strike"));
    assert.ok(resWide.matchedCards.some(c => c.id === "shockwave"));
    assert.ok(resWide.tokenReport.used <= 4200);
    assert.ok(resWide.contextPrompt.includes("drawBolt") || resWide.contextPrompt.includes("ground_sigil") || resWide.contextPrompt.includes("main_bolt"));

    // Tight budget should force graceful downgrade to L1 or L0 without overflowing crash
    const resTight = compileGenerationContext({
      prompt: "@剑 @拳 @雷落 @法阵 @月牙 @气浪 复合全集招式",
      targetKind: "body",
      budget: 750,
      cardStore: store
    });
    assert.ok(resTight.matchedCards.length === 6);
    assert.ok(resTight.matchedCards.some(c => c.level === "L0" || c.level === "L1"));
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("part-splitter decomposes monolithic body by @section and builds fallback blueprint", () => {
  const src = [
    'import { clamp } from "../../core/math.js";',
    "function helperLine(surf) { surf.line(64, 10, 64, 88, 2, 6); }",
    "export default {",
    '  id: "mono_bolt",',
    '  name: "单体落雷",',
    "  draw(surf, t) {",
    "    const CX = 64;",
    "    // @section main_bolt",
    "    helperLine(surf);",
    "    // @section ground_ripple",
    "    surf.ring(CX, 96, 10 + t * 20, 2, 5);",
    "    return { impact: 1, energy: 1, headX: 64, headY: 64 };",
    "  }",
    "};"
  ].join("\n");

  const split = splitBodySourceIntoParts({ source: src, baseId: "mono_bolt", baseName: "单体落雷" });
  assert.equal(split.parts.length, 2);
  assert.equal(split.parts[0].role, "main_bolt");
  assert.equal(split.parts[1].role, "ground_ripple");
  assert.ok(split.parts[0].code.includes("helperLine"));
  // V2.4 stage_128: split parts preserve shared stage coordinates with identity transform (zero double-squash)
  assert.equal(split.parts[1].transform.scaleY, 1);
  assert.equal(split.parts[1].transform.y, 0);

  const bp = parseOrBuildBlueprint({ prompt: "苍穹闪电劈落地面激起波纹" });
  assert.ok(bp.parts.length >= 2);
  assert.ok(bp.parts.some(p => p.role === "ground_ripple"));
});

test("host handler smart import auto-detects pixelfx code vs markdown without user picking protocol", async () => {
  const { createStudioHostHandlers } = await import("../vfx-studio/host/core-handlers.mjs");
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_smart_imp_"));
  try {
    const handlers = createStudioHostHandlers({
      studioDir: path.resolve("vfx-studio"),
      projectsDir: tmpProj,
      templatesDir: path.resolve("vfx-studio/sdk/templates")
    });
    const resPfx = handlers.importCardFromPackage("ctx.arc(64, 64, 22, 0, Math.PI * 2); requestAnimationFrame(loop);");
    assert.equal(resPfx.ok, true);
    assert.equal(resPfx.detectedKind, "pixelfx");
    assert.equal(resPfx.card.sourceType, "pixelfx");

    const resMd = handlers.importCardFromPackage("# 冰霜圆环 @冰环\n- 边缘清脆高光 L5-L6。");
    assert.equal(resMd.ok, true);
    assert.equal(resMd.detectedKind, "markdown");
    assert.ok(resMd.card.triggers.includes("冰环"));
  } finally {
    fs.rmSync(tmpProj, { recursive: true, force: true });
  }
});

test("fast vs deep mode enforces strict thinking policy and streams <thinking> blocks in deep mode", async () => {
  const { resolveModeThinkingFlag, createDeepThinkingStreamBridge } = await import("../vfx-studio/ai/generator.mjs");

  // Fast mode MUST always forceDisableThinking = true
  assert.equal(resolveModeThinkingFlag("fast"), true);
  assert.equal(resolveModeThinkingFlag("fast", { attempt: 1 }), true);
  // Deep mode enables thinking on attempt 1 without pre-frozen notes, disables on frozen/retry
  assert.equal(resolveModeThinkingFlag("deep", { attempt: 1 }), false);
  assert.equal(resolveModeThinkingFlag("deep", { initialThinking: "frozen notes" }), true);
  assert.equal(resolveModeThinkingFlag("deep", { attempt: 2 }), true);

  const deepEvents = [];
  const deepBridge = createDeepThinkingStreamBridge(ev => deepEvents.push(ev), true);
  deepBridge({ type: "progress", codeDelta: "<thinking>阶段1：先画蓄力闪光" });
  deepBridge({ type: "progress", codeDelta: "，阶段2：电弧劈地</thinking>export default { id: 'x' };" });
  const joinedThink = deepEvents.map(e => e.thinkingDelta || "").join("");
  const joinedCode = deepEvents.map(e => e.codeDelta || "").join("");
  assert.ok(joinedThink.includes("阶段1：先画蓄力闪光"));
  assert.ok(joinedThink.includes("阶段2：电弧劈地"));
  assert.ok(joinedCode.includes("export default"));

  // Fast bridge suppresses thinkingDelta completely
  const fastEvents = [];
  const fastBridge = createDeepThinkingStreamBridge(ev => fastEvents.push(ev), false);
  fastBridge({ type: "progress", thinkingDelta: "should be dropped" });
  fastBridge({ type: "progress", codeDelta: "export default {};" });
  assert.equal(fastEvents.length, 1);
  assert.equal(fastEvents[0].codeDelta, "export default {};");
});

test("studio settings persist theme/exportDir and saveExportToDisk writes directly to configured folder", async () => {
  const { createStudioHostHandlers } = await import("../vfx-studio/host/core-handlers.mjs");
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_settings_test_"));
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_export_out_"));
  try {
    const handlers = createStudioHostHandlers({
      studioDir: path.resolve("vfx-studio"),
      projectsDir: tmpProj,
      templatesDir: path.resolve("vfx-studio/sdk/templates")
    });
    const initial = handlers.getSettings().settings;
    assert.equal(initial.theme, "dark");

    const updated = handlers.saveSettings({
      theme: "light",
      exportDir: tmpOut,
      alsoBrowserDownload: false
    }).settings;
    assert.equal(updated.theme, "light");
    assert.equal(updated.exportDir, tmpOut);
    assert.equal(updated.alsoBrowserDownload, false);

    // Reloaded settings reflect persisted disk file
    assert.equal(handlers.getSettings().settings.theme, "light");

    // PixelPipeline: only what is a PNG is saved as one
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(40, 7)]), payloadBase64 = png.toString("base64");
    const saved = handlers.saveExportToDisk({ filename: "slash_20f.png", base64: payloadBase64 });
    assert.equal(saved.ok, true);
    assert.ok(fs.existsSync(saved.savedPath));
    assert.ok(fs.readFileSync(saved.savedPath).equals(png));
  } finally {
    fs.rmSync(tmpProj, { recursive: true, force: true });
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("lifecycle reference library covers anticipation/process/dissipation/composite and every card renders valid pixel frames", async () => {
  const { IndexSurface } = await import("../vfx-studio/sdk/core/index-surface.js");
  const { pathToFileURL } = await import("node:url");
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_lifecycle_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const list = store.listCards();
    assert.ok(list.length >= 14, `Expected >= 14 built-in lifecycle cards, got ${list.length}`);

    const byPhase = { anticipation: [], process: [], dissipation: [], composite: [] };
    for (const c of list) {
      assert.ok(byPhase[c.phase], `Unexpected phase '${c.phase}' on card ${c.id}`);
      assert.ok(c.paletteId, `Missing paletteId on built-in card ${c.id}`);
      byPhase[c.phase].push(c);

      // Import actual src/reference.js module and verify non-empty pixel silhouette + dark rim
      const refPath = path.resolve("vfx-studio/sdk/cards", c.id, "src/reference.js");
      assert.ok(fs.existsSync(refPath), `Missing reference.js for card ${c.id}`);
      const mod = await import(pathToFileURL(refPath).href);
      const sample = Object.values(mod).find(v => v && typeof v === "object" && typeof v.draw === "function");
      assert.ok(sample, `Card ${c.id} reference.js must export an object with draw(surf, t)`);

      const dur = Number(sample.durationSec) || 1.0;
      let peakPixels = 0;
      let sawDarkRim = false;
      let sawHotCore = false;
      for (const frac of [0.18, 0.42, 0.65, 0.82]) {
        const surf = new IndexSurface(128, 128);
        sample.draw(surf, dur * frac);
        let count = 0;
        for (let i = 0; i < surf.level.length; i++) {
          const lv = surf.level[i];
          if (lv > 0) count++;
          if (lv === 1) sawDarkRim = true;
          if (lv >= 5) sawHotCore = true;
        }
        if (count > peakPixels) peakPixels = count;
      }
      assert.ok(peakPixels >= 180, `Card ${c.id} silhouette too sparse (peak ${peakPixels}px)`);
      assert.ok(sawDarkRim, `Card ${c.id} missing dark silhouette rim (lv=1)`);
      assert.ok(sawHotCore, `Card ${c.id} missing high-contrast highlight (lv>=5)`);
    }

    assert.ok(byPhase.anticipation.length >= 4, "Expected >= 4 anticipation cards");
    assert.ok(byPhase.process.length >= 5, "Expected >= 5 process cards");
    assert.ok(byPhase.dissipation.length >= 4, "Expected >= 4 dissipation cards");
    assert.ok(byPhase.composite.length >= 1, "Expected >= 1 composite lifecycle card");

    // Verify context-engine injects lifecycle phase semantics
    const ctxRes = compileGenerationContext({
      prompt: "@聚气 @月牙 @灰烬 三段连携技",
      targetKind: "body",
      budget: 4200,
      cardStore: store
    });
    assert.ok(ctxRes.contextPrompt.includes("起势"));
    assert.ok(ctxRes.contextPrompt.includes("过程"));
    assert.ok(ctxRes.contextPrompt.includes("消散"));
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("upgraded original built-in bodies render crisp pixel silhouettes with dark rim and synthesize finite stereo audio", async () => {
  const { IndexSurface } = await import("../vfx-studio/sdk/core/index-surface.js");
  const { mulberry32 } = await import("../vfx-studio/sdk/core/math.js");
  const bodiesMod = await import("../vfx-studio/sdk/assets/bodies/index.js");
  // PixelPipeline: the old ids keep their old look, upstream's new ones stand beside them
  const upgradedIds = ["dimensional_slash_v29", "black_hole_v29", "nuclear_plume_v29", "hit_burst_v29"];
  const allBodies = bodiesMod.default;
  const bodySource = fs.readFileSync(path.resolve("vfx-studio/sdk/assets/bodies/index.js"), "utf8");

  for (const id of upgradedIds) {
    const body = allBodies.find(b => b.id === id);
    assert.ok(body, `Missing upgraded built-in body ${id}`);
    assert.equal(typeof body.draw, "function");
    assert.equal(typeof body.audioFx, "function", `Body ${id} should provide bespoke audioFx`);

    let peakPixels = 0;
    let sawDarkRim = false;
    let sawHot = false;
    for (const frac of [0.15, 0.35, 0.55, 0.78]) {
      const surf = new IndexSurface(128, 128);
      const tel = body.draw(surf, body.durationSec * frac);
      assert.equal(typeof tel?.impact, "number");
      assert.equal(typeof tel?.energy, "number");
      let lit = 0;
      for (let i = 0; i < surf.level.length; i++) {
        const lv = surf.level[i];
        if (lv > 0) lit++;
        if (lv === 1) sawDarkRim = true;
        if (lv === 6) sawHot = true;
      }
      if (lit > peakPixels) peakPixels = lit;
    }
    assert.ok(peakPixels >= 400, `Upgraded body ${id} peak silhouette too sparse (${peakPixels}px)`);
    assert.ok(sawDarkRim, `Upgraded body ${id} missing dark silhouette rim (lv=1)`);
    assert.ok(sawHot, `Upgraded body ${id} missing blazing core/edge highlight (lv=6)`);

    // Verify bespoke DSP audioFx produces non-silent finite stereo PCM
    const sr = 22050;
    const n = Math.ceil(body.durationSec * sr);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    body.audioFx(L, R, { sr, rng: mulberry32(42) });
    let peak = 0;
    for (let i = 0; i < n; i++) {
      assert.ok(Number.isFinite(L[i]) && Number.isFinite(R[i]), `Non-finite audio sample in ${id}`);
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    }
    assert.ok(peak > 0.1, `Audio peak too silent for ${id} (${peak})`);
  }

  // Confirm @section anchors are present for surgical part-splitting
  assert.ok(bodySource.includes("// @section draw:triple_cleave"));
  assert.ok(bodySource.includes("// @section draw:accretion_vortex"));
  assert.ok(bodySource.includes("// @section draw:mushroom_plume"));
  assert.ok(bodySource.includes("// @section draw:star_spikes"));
});

test("Stage 1 contract planner uses zero-conflict JSON prefix, caps card distillation to L1 (no JS source), and classifies fatal channel errors", async () => {
  const { buildContractPlannerSystemPrefix } = await import("../vfx-studio/ai/context-engine.mjs");
  const { isFatalChannelError } = await import("../vfx-studio/ai/generator.mjs");
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_stage1_ctx_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const sys = buildContractPlannerSystemPrefix();
    assert.ok(sys.includes("vfx-composite-contract/1"));
    assert.ok(!sys.includes("export default"), "Stage 1 planner system prompt must NOT command JS export default");

    const ctxFull = compileGenerationContext({
      prompt: "@拔刀 @月牙 @灰烬 紫色居合雷斩",
      targetKind: "body",
      budget: 4200,
      maxCardLevel: "L2",
      cardStore: store
    });
    const ctxStage1 = compileGenerationContext({
      prompt: "@拔刀 @月牙 @灰烬 紫色居合雷斩",
      targetKind: "body",
      budget: 1800,
      maxCardLevel: "L1",
      cardStore: store
    });
    assert.ok(ctxFull.contextPrompt.includes("```js"), "Stage 2 L2 context should include reference JS code");
    assert.ok(!ctxStage1.contextPrompt.includes("```js"), "Stage 1 L1 context must strip JS reference source blocks");
    assert.ok(ctxStage1.tokenReport.used < ctxFull.tokenReport.used, "Stage 1 prompt should be strictly leaner than Stage 2");

    // Fatal vs soft-timeout classification
    assert.equal(isFatalChannelError(new Error("Anthropic API 鉴权失败 (HTTP 401): invalid key")), true);
    assert.equal(isFatalChannelError(new Error("网络/流式连接中断 (ENOTFOUND)")), true);
    assert.equal(isFatalChannelError(new Error("claude 退出码 1: network unreachable")), true);
    assert.equal(isFatalChannelError(new Error("上游 API 响应超时 (22s)")), false);
    assert.equal(isFatalChannelError(Object.assign(new Error("空闲超时"), { code: "STREAM_IDLE_TIMEOUT" })), false);
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});

test("V2.7 reference card inheritance injects 100% untruncated source, binds lifecycle cards per part, aligns all 14 topologies, infers palette, and enforces sandbox craft gates", async () => {
  const { bindCardsToContractParts, inferPromptPaletteId } = await import("../vfx-studio/ai/part-splitter.mjs");
  const { runSandboxTest } = await import("../vfx-studio/ai/generator.mjs");
  const tmpCards = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_v27_cards_"));
  try {
    const store = createCardStore({ userCardsDir: tmpCards });
    const allCards = store.listCards();

    // 1. All 14 cards have synchronized beats/anchors/peakFrames AND 100% untruncated bound injection
    for (const c of allCards) {
      const full = store.getCard(c.id);
      assert.ok(full.topology?.beats?.impactFrame != null, `Card ${c.id} topology missing beats`);
      assert.ok(full.topology?.anchors?.impactPoint, `Card ${c.id} topology missing anchors`);
      for (const p of full.topology.parts) {
        assert.ok(Number.isFinite(p.peakFrame), `Card ${c.id} part ${p.role} missing peakFrame`);
        assert.ok(Number.isFinite(p.zOrder), `Card ${c.id} part ${p.role} missing zOrder`);
      }

      const refCode = full.srcFiles["reference.js"].trim();
      const ctx = compileGenerationContext({
        prompt: `测试 @${full.triggers[0]}`,
        targetKind: "body",
        boundCardId: full.id,
        blueprintPart: full.topology.parts[0],
        cardStore: store
      });
      assert.ok(ctx.cardKnowledgeBlock.includes("<reference_card_inheritance"), `Missing inheritance tag for ${c.id}`);
      assert.ok(ctx.cardKnowledgeBlock.includes(refCode), `Reference card ${c.id} source was truncated!`);
    }

    // Verify sword impact timing alignment (gap <= 1 frame between giant_sword peak and sword_impact start)
    const swordTopo = store.getCard("sword").topology;
    const giant = swordTopo.parts.find(p => p.role === "giant_sword");
    const impact = swordTopo.parts.find(p => p.role === "sword_impact");
    assert.ok(Math.abs(impact.frameStart - giant.peakFrame) <= 1, "sword_impact must start at giant_sword landing");

    // 2. Multi-card lifecycle per-part binding + Stage 2 isolation
    const multiParts = [
      { role: "draw_windup", name: "起势拔刀寒芒", zone: "back_aura", frameStart: 0, peakFrame: 4, frameEnd: 8 },
      { role: "main_slash", name: "弯月斩击主弧", zone: "hero_body", frameStart: 6, peakFrame: 10, frameEnd: 16 },
      { role: "ember_fade", name: "灰烬烟浪消散", zone: "front_sparks", frameStart: 12, peakFrame: 16, frameEnd: 23 }
    ];
    const matched = [
      { id: "blade_draw_glint", explicit: true },
      { id: "crescent_slash", explicit: true },
      { id: "ember_dissolve_plume", explicit: true }
    ];
    const bound = bindCardsToContractParts(multiParts, { anticipationFrame: 3, impactFrame: 10, dissipateFrame: 22 }, matched, id => store.getCard(id));
    assert.equal(bound[0].sourceCardId, "blade_draw_glint");
    assert.equal(bound[1].sourceCardId, "crescent_slash");
    assert.equal(bound[2].sourceCardId, "ember_dissolve_plume");

    const slashCtx = compileGenerationContext({
      prompt: "@拔刀 @月牙 @灰烬 烈焰居合斩",
      targetKind: "body",
      boundCardId: bound[1].sourceCardId,
      blueprintPart: bound[1],
      cardStore: store
    });
    assert.ok(slashCtx.cardKnowledgeBlock.includes("crescentSlashCard"));
    assert.ok(!slashCtx.cardKnowledgeBlock.includes("emberDissolvePlumeCard"), "Bound part must NOT leak sibling card source");

    // 3. Palette inference priority: explicit prompt color > card paletteId > contract paletteId
    assert.equal(inferPromptPaletteId("剑魔法特效 @剑", "azure", ["elem_holy"]), "elem_holy");
    assert.equal(inferPromptPaletteId("紫色居合雷斩 @剑", "azure", ["elem_holy"]), "elem_thunder");
    assert.equal(inferPromptPaletteId("烈焰圣剑 @剑", "azure", ["elem_holy"]), "elem_fire");

    // 4. Sandbox craft guardrails reject flat/no-dark-rim white blobs & pass rich multi-level dark-rimmed art
    const whiteBlobCode = `
      export default {
        id: "bad_blob", type: "body", name: "白球", durationSec: 0.8,
        draw(surf, t) {
          surf.disk(64, 64, 14 + t * 18, 6);
          return { impact: 1, energy: 1, headX: 64, headY: 64 };
        }
      };
    `;
    const sbBad = await runSandboxTest(whiteBlobCode, "body", 2500, false, null, { isSubPart: true });
    assert.equal(sbBad.ok, false);
    assert.ok(/CRAFT_NO_DARK_RIM|CRAFT_FLAT_SHADING|CRAFT_OVERBLOWN_WHITE/.test(sbBad.error));

    const goodArtCode = `
      export default {
        id: "good_art", type: "body", name: "好剑", durationSec: 0.8,
        draw(surf, t) {
          const r = 10 + t * 16;
          surf.disk(64, 64, r, 3);
          surf.disk(64, 64, r * 0.65, 4);
          surf.disk(64, 64, r * 0.3, 6);
          surf.addDarkRim(2);
          return { impact: 1, energy: 1, headX: 64, headY: 64 };
        }
      };
    `;
    const sbGood = await runSandboxTest(goodArtCode, "body", 2500, false, null, { isSubPart: true });
    assert.equal(sbGood.ok, true, sbGood.error);
  } finally {
    fs.rmSync(tmpCards, { recursive: true, force: true });
  }
});
