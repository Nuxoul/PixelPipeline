import test from "node:test";
import assert from "node:assert/strict";
import { createRegistry } from "../vfx-studio/sdk/assets/registry.js";
import { compileVfxFile, createVfxFile } from "../vfx-studio/sdk/core/vfx-file.js";
import { renderClip } from "../vfx-studio/sdk/core/pipeline.js";
import { bakeClipAudio } from "../vfx-studio/sdk/audio/clip-audio.js";
import { PHYSICAL_RECIPES, previewSingleRecipeWav } from "../vfx-studio/sdk/audio/recipe-forge.js";
import { auditRenderedAudio } from "../vfx-studio/sdk/audio/sfx-critic.js";
import { encodeStereoWavBlob } from "../vfx-studio/sdk/audio/dsp_core.js";
import { checkAudioMixQuality, detectEarshotCapabilities, fitAudioSampleToRecipe } from "../vfx-studio/ai/earshot-bridge.mjs";

test("all 12 built-in physical audio recipes synthesize finite stereo punchy audio passing sfxCheck", () => {
  const keys = Object.keys(PHYSICAL_RECIPES);
  assert.ok(keys.length >= 12);

  for (const id of keys) {
    const res = previewSingleRecipeWav(id, 0.9);
    assert.ok(res.L.length > 10000);
    const check = auditRenderedAudio(res.L, res.R, {
      sr: res.sr,
      fps: 24,
      telemetry: [{ frame: 2, impact: 1.0, energy: 1.0 }]
    });
    assert.ok(check.score >= 60, `${id} scored too low: ${check.score} (${check.issues.join(", ")})`);
    assert.equal(check.metrics.clippingRatio <= 0.01, true, `${id} clipped`);
  }
});

test("sfx-critic flags silent buffers and hard-clipped distortions accurately", () => {
  const silent = new Float32Array(22050);
  const silentCheck = auditRenderedAudio(silent, silent);
  assert.equal(silentCheck.ok, false);
  assert.ok(silentCheck.issues.some(i => i.includes("音量过弱")));

  const clipped = new Float32Array(22050);
  clipped.fill(1.0);
  const clipCheck = auditRenderedAudio(clipped, clipped);
  assert.equal(clipCheck.ok, false);
  assert.ok(clipCheck.issues.some(i => i.includes("削波")));
});

test("clip-audio synthesizes multi-layer per-part audioRecipe with spatial pan and returns sfxCheck", () => {
  const reg = createRegistry();
  const file = createVfxFile({ preset: "body", name: "DualLayerAudio" });
  const bodyNode = file.graph.nodes.find(n => n.type === "body");
  assert.ok(bodyNode);
  bodyNode.data.audioRecipe = { ...PHYSICAL_RECIPES.lightning_strike, recipeId: "lightning_strike", material: "lightning" };
  bodyNode.data.transform = { x: -16, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 };

  const compiled = compileVfxFile(file, reg);
  const render = renderClip(compiled, reg);
  const baked = bakeClipAudio(render, compiled, reg);
  assert.ok(baked.wetL instanceof Float32Array);
  assert.ok(baked.sfxCheck);
  assert.ok(baked.sfxCheck.score >= 60);
});

test("earshot-bridge detects capabilities, decodes WAV, fits recipe, and checks audio quality", async () => {
  const caps = detectEarshotCapabilities(true);
  assert.equal(caps.nativeForge, true);

  const synth = previewSingleRecipeWav("steel_slash", 0.75);
  const wavBlob = encodeStereoWavBlob(synth.L, synth.R);
  const wavBuf = Buffer.from(await wavBlob.arrayBuffer());
  const wavB64 = wavBuf.toString("base64");

  const fitted = await fitAudioSampleToRecipe({ wavBase64: wavB64, materialHint: "steel" });
  assert.equal(fitted.ok, true);
  assert.equal(fitted.recipe.format, "vfx-audio-recipe/1");
  assert.ok(fitted.recipe.kick || fitted.recipe.whoosh);

  const qc = checkAudioMixQuality({ wavBase64: wavB64, fps: 24, telemetry: [{ frame: 2, impact: 0.9, energy: 1 }] });
  assert.equal(qc.ok, true);
  assert.ok(qc.sfxCheck.score >= 60);
});

test("switching physical recipes on the same clip yields dramatically distinct waveforms and spectral brightness", () => {
  const reg = createRegistry();
  const bakeWith = recipeId => {
    const file = createVfxFile({ preset: "curve", name: `AudioDiff_${recipeId}` });
    const layer = file.graph.nodes.find(n => n.type === "ribbon" || n.type === "curve");
    assert.ok(layer);
    layer.data.audioRecipe = { ...PHYSICAL_RECIPES[recipeId], recipeId };
    const compiled = compileVfxFile(file, reg);
    const render = renderClip(compiled, reg);
    return bakeClipAudio(render, compiled, reg);
  };

  const steel = bakeWith("steel_slash");
  const thunder = bakeWith("lightning_strike");
  const arcane = bakeWith("arcane_rune");
  const ice = bakeWith("ice_shatter");

  // Verify waveforms differ substantially (not masked by static V1 bed!)
  let diffSum = 0;
  const n = Math.min(steel.wetL.length, thunder.wetL.length);
  for (let i = 0; i < n; i++) diffSum += Math.abs(steel.wetL[i] - thunder.wetL[i]);
  const meanDiff = diffSum / n;
  assert.ok(meanDiff > 0.04, `steel vs thunder waveforms too similar (meanDiff=${meanDiff.toFixed(4)})`);

  // Ice crystal shimmer must be substantially brighter than heavy ground thunder/sub
  assert.ok(
    ice.sfxCheck.metrics.zeroCrossHz > thunder.sfxCheck.metrics.zeroCrossHz * 1.4,
    `Expected ice brightness (${ice.sfxCheck.metrics.zeroCrossHz}Hz) >> thunder (${thunder.sfxCheck.metrics.zeroCrossHz}Hz)`
  );
  assert.ok(arcane.sfxCheck.score >= 70 && thunder.sfxCheck.score >= 70 && steel.sfxCheck.score >= 70);
});
