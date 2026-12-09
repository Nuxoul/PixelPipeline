/**
 * Isolated Node Worker Thread sandbox for validating AI-generated Pixel VFX ESM plugins.
 * Imports the candidate module from a base64 data URI, runs 3 real render frames on IndexSurface,
 * and verifies zero runtime errors, valid pixel output, and valid contract fields.
 */
import { parentPort, workerData } from "node:worker_threads";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { code, kind, sdkCoreDir, customAudio = false, contractCheck = null } = workerData;

function rewriteImportsForSandbox(src) {
  const baseUrl = pathToFileURL(sdkCoreDir + path.sep).href;
  return src.replace(
    /(from\s+["'])(?:\/sdk\/core\/|\.\.\/\.\.\/sdk\/core\/|\.\.\/\.\.\/core\/)([a-zA-Z0-9_-]+\.js)(["'])/g,
    (_, pre, file, post) => `${pre}${baseUrl}${file}${post}`
  );
}

async function run() {
  const { IndexSurface } = await import(pathToFileURL(path.join(sdkCoreDir, "index-surface.js")).href);
  const { mulberry32 } = await import(pathToFileURL(path.join(sdkCoreDir, "math.js")).href);
  const { auditRenderedAudio } = await import(pathToFileURL(path.resolve(sdkCoreDir, "../audio/sfx-critic.js")).href);

  const rewritten = rewriteImportsForSandbox(code);
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, "utf8").toString("base64")}`;
  const mod = await import(dataUrl);
  const asset = mod.default;

  if (!asset || typeof asset !== "object") {
    throw new Error("Module must `export default { ... }` an asset object");
  }
  if (!asset.id || typeof asset.id !== "string") throw new Error("Missing string `id`");
  if (!asset.name || typeof asset.name !== "string") throw new Error("Missing string `name`");

  const stageW = Math.max(32, Math.min(512, Math.round(Number(contractCheck?.stageWidth) || Number(asset.stageWidth) || 128)));
  const stageH = Math.max(32, Math.min(512, Math.round(Number(contractCheck?.stageHeight) || Number(asset.stageHeight) || 128)));
  const surf = new IndexSurface(stageW, stageH);
  const countNonZero = () => {
    let n = 0;
    for (let i = 0; i < surf.level.length; i++) if (surf.level[i] > 0) n++;
    return n;
  };

  let maxPixels = 0;
  let spatialMetrics = null;

  if (kind === "body") {
    if (typeof asset.draw !== "function") throw new Error("body asset must implement `draw(surf, t)`");
    const dur = Math.max(0.2, Number(asset.durationSec) || 0.8);
    const snapshots = [];
    let maxHighlight = 0;
    let maxDarkRim = 0;
    let peakHotRatio = 0;
    const distinctLevels = new Set();
    let activeFrames = 0;
    const W = surf.w, H = surf.h;
    let peakInsideRatio = 1;
    let peakCx = W * 0.5, peakCy = H * 0.5;
    let peakBounds = [W * 0.5, H * 0.5, W * 0.5, H * 0.5];
    let uMinX = W, uMinY = H, uMaxX = -1, uMaxY = -1;
    let totalSumX = 0, totalSumY = 0, totalPx = 0;
    const isSubPart = Boolean(contractCheck?.isSubPart);
    const hasPeakU = Number.isFinite(Number(contractCheck?.peakU));
    const pU = hasPeakU ? Math.max(0.12, Math.min(0.88, Number(contractCheck.peakU))) : 0.45;
    const sampleFracs = hasPeakU
      ? [
          Math.max(0.04, pU * 0.28),
          Math.max(0.1, pU * 0.65),
          pU,
          Math.min(0.88, pU + (1 - pU) * 0.45),
          Math.min(0.95, pU + (1 - pU) * 0.8)
        ]
      : [0.12, 0.28, 0.45, 0.62, 0.82];
    let contractPeakPixels = 0;
    let contractPeakCx = W * 0.5, contractPeakCy = H * 0.5;

    for (let fi = 0; fi < sampleFracs.length; fi++) {
      const frac = sampleFracs[fi];
      surf.clear();
      const tele = asset.draw(surf, dur * frac);
      let px = 0, hi = 0, darkRim = 0, inside = 0, sumX = 0, sumY = 0;
      let fMinX = W, fMinY = H, fMaxX = -1, fMaxY = -1;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        const inY = y >= 2 && y < H - 2;
        for (let x = 0; x < W; x++) {
          const lv = surf.level[row + x];
          if (lv > 0) {
            px++;
            distinctLevels.add(lv);
            sumX += x;
            sumY += y;
            if (x < fMinX) fMinX = x;
            if (y < fMinY) fMinY = y;
            if (x > fMaxX) fMaxX = x;
            if (y > fMaxY) fMaxY = y;
            if (lv === 1) darkRim++;
            if (lv >= 5) hi++;
            if (inY && x >= 2 && x < W - 2) inside++;
          }
        }
      }
      if (px > 0) {
        totalPx += px;
        totalSumX += sumX;
        totalSumY += sumY;
        if (fMinX < uMinX) uMinX = fMinX;
        if (fMinY < uMinY) uMinY = fMinY;
        if (fMaxX > uMaxX) uMaxX = fMaxX;
        if (fMaxY > uMaxY) uMaxY = fMaxY;
      }
      if (fi === 2) {
        contractPeakPixels = px;
        if (px > 0) {
          contractPeakCx = sumX / px;
          contractPeakCy = sumY / px;
        }
      }
      if (px >= (isSubPart ? 24 : 40)) activeFrames++;
      if (px > maxPixels) {
        maxPixels = px;
        peakInsideRatio = px > 0 ? inside / px : 1;
        peakHotRatio = px > 0 ? hi / px : 0;
        peakCx = px > 0 ? sumX / px : W * 0.5;
        peakCy = px > 0 ? sumY / px : H * 0.5;
        peakBounds = px > 0 ? [fMinX, fMinY, fMaxX, fMaxY] : [W * 0.5, H * 0.5, W * 0.5, H * 0.5];
      }
      if (hi > maxHighlight) maxHighlight = hi;
      if (darkRim > maxDarkRim) maxDarkRim = darkRim;
      snapshots.push(surf.level.slice());
      if (tele && (Number.isNaN(tele.headX) || Number.isNaN(tele.headY))) {
        throw new Error("draw() returned NaN in telemetry");
      }
    }
    const minSilhouettePx = isSubPart ? 110 : 220;
    if (maxPixels < minSilhouettePx) {
      throw new Error(`body draw() silhouette is too tiny/sparse (peak=${maxPixels}px, need >= ${minSilhouettePx}px); build bold volumetric shapes with surf.poly()/surf.quadRibbon()/surf.ring()`);
    }
    if (hasPeakU && contractPeakPixels < 64) {
      throw new Error(`body draw() missed contracted peak frame u=${pU.toFixed(2)} (got only ${contractPeakPixels}px); ensure peak silhouette burst occurs around t=${(dur * pU).toFixed(2)}s`);
    }
    if (maxHighlight < (isSubPart ? 14 : 24)) {
      throw new Error(`body draw() lacks bright highlight contrast (peak lv>=5 is ${maxHighlight}px); add lv=5..6 hot cores/edges and surf.glint()`);
    }
    if (!contractCheck?.relaxCraftGate) {
      if (maxDarkRim < 8) {
        throw new Error(`CRAFT_NO_DARK_RIM: 缺少 lv=1 暗轮廓收边 (peak lv=1 仅 ${maxDarkRim}px)；必须在 draw() 结尾调用 surf.addDarkRim(2) 并为立体体块保留暗部反差！`);
      }
      if (distinctLevels.size < 3) {
        throw new Error(`CRAFT_FLAT_SHADING: 画面退化为单调少色阶块 (仅用到 ${distinctLevels.size} 个色阶)；请检查渐变跨度坐标正负号（如 yTip > yHilt 时 span = yTip - yHilt），分层写出 lv=1暗边 + lv=2..4体块 + lv=5..6热锋！`);
      }
      if (maxPixels > 300 && peakHotRatio > 0.78) {
        throw new Error(`CRAFT_OVERBLOWN_WHITE: 峰值帧高光占比高达 ${Math.round(peakHotRatio * 100)}%（整片死白糊块）；请将 lv=5..6 严格收束在核心刃口/尖端，主体体积改用 lv=2..4 分层！`);
      }
    }
    if (activeFrames < 2) {
      throw new Error(`body draw() is visible in only ${activeFrames}/5 sampled frames; ensure animation spans anticipation, peak strike, and dissolve`);
    }
    const avgCx = totalPx > 0 ? totalSumX / totalPx : peakCx;
    const avgCy = totalPx > 0 ? totalSumY / totalPx : peakCy;
    const refCx = contractPeakPixels >= 64 ? contractPeakCx : peakCx;
    const refCy = contractPeakPixels >= 64 ? contractPeakCy : peakCy;
    const unionBounds = uMaxX >= uMinX ? [uMinX, uMinY, uMaxX, uMaxY] : peakBounds;
    spatialMetrics = {
      centroid: [Math.round(refCx), Math.round(refCy)],
      avgCentroid: [Math.round(avgCx), Math.round(avgCy)],
      bounds: unionBounds,
      peakBounds
    };

    const sp = contractCheck?.spatial;
    const marginMin = sp ? Math.min(6, Math.floor(Math.min(W, H) * 0.08)) : Math.min(12, Math.floor(Math.min(W, H) * 0.12));
    if (peakInsideRatio < 0.30 || peakCx < marginMin || peakCx > W - marginMin || peakCy < marginMin || peakCy > H - marginMin) {
      throw new Error(`body draw() is mostly clipped at the edge of the ${W}x${H} stage (centroid=${Math.round(peakCx)},${Math.round(peakCy)})`);
    }

    // Hard Spatial Contract Alignment Gate (unified shared stage coordinates)
    if (sp && Array.isArray(sp.center) && !contractCheck?.relaxSpatialGate) {
      const [tcx, tcy] = sp.center;
      const [b0, b1, b2, b3] = Array.isArray(sp.bounds) && sp.bounds.length >= 4
        ? sp.bounds
        : [Math.max(4, tcx - Math.round(W * 0.3)), Math.max(4, tcy - Math.round(H * 0.3)), Math.min(W - 4, tcx + Math.round(W * 0.3)), Math.min(H - 4, tcy + Math.round(H * 0.3))];
      const boxW = Math.max(24, b2 - b0);
      const boxH = Math.max(24, b3 - b1);

      const interW = Math.max(0, Math.min(unionBounds[2], b2) - Math.max(unionBounds[0], b0));
      const interH = Math.max(0, Math.min(unionBounds[3], b3) - Math.max(unionBounds[1], b1));
      const hasOverlap = interW >= 6 && interH >= 6;

      if (sp.mode === "span" && Array.isArray(sp.from) && Array.isArray(sp.to)) {
        const [fx, fy] = sp.from;
        const [tx, ty] = sp.to;
        const spanLen = Math.hypot(tx - fx, ty - fy);
        const distCenter = Math.hypot(avgCx - tcx, avgCy - tcy);
        const maxCenterDrift = Math.max(26, Math.round(spanLen * 0.36));
        // Check axis span coverage (horizontal vs vertical dominance)
        const spanDx = Math.abs(tx - fx), spanDy = Math.abs(ty - fy);
        const actualW = unionBounds[2] - unionBounds[0];
        const actualH = unionBounds[3] - unionBounds[1];
        const dominantCoverage = spanDy >= spanDx
          ? actualH / Math.max(1, spanDy)
          : actualW / Math.max(1, spanDx);
        // Distance from union bbox to target endpoint `to`
        const clampToX = Math.max(unionBounds[0], Math.min(unionBounds[2], tx));
        const clampToY = Math.max(unionBounds[1], Math.min(unionBounds[3], ty));
        const endpointGap = Math.hypot(tx - clampToX, ty - clampToY);

        if (!hasOverlap || distCenter > maxCenterDrift || (spanLen >= 30 && dominantCoverage < 0.42) || endpointGap > 24) {
          throw new Error(
            `SPATIAL_MISMATCH(span): 实测像素包围盒 [x:${unionBounds[0]}..${unionBounds[2]}, y:${unionBounds[1]}..${unionBounds[3]}] 质心(${Math.round(avgCx)},${Math.round(avgCy)}) 未对齐跨距契约 from=[${fx},${fy}] -> to=[${tx},${ty}] (末端距目标点 ${Math.round(endpointGap)}px, 覆盖率 ${Math.round(dominantCoverage * 100)}%)。外层 transform 恒等，请直接在绝对坐标 [${fx},${fy}] 到 [${tx},${ty}] 之间绘制！`
          );
        }
      } else {
        const dist = Math.hypot(refCx - tcx, refCy - tcy);
        const maxDrift = Math.max(20, Math.round(Math.max(boxW, boxH) * 0.30));
        if (!hasOverlap || dist > maxDrift) {
          throw new Error(
            `SPATIAL_MISMATCH(${sp.mode || "point"}): 实测像素包围盒 [x:${unionBounds[0]}..${unionBounds[2]}, y:${unionBounds[1]}..${unionBounds[3]}] 质心(${Math.round(refCx)},${Math.round(refCy)}) 偏离契约目标区域 [x:${b0}..${b2}, y:${b1}..${b3}] 中心(${tcx},${tcy}) 达 ${Math.round(dist)}px。外层 transform 恒等，请直接以绝对坐标 (${tcx},${tcy}) 为中心绘制！`
          );
        }
      }
    }

    let frameDiff = 0;
    for (let i = 0; i < snapshots[0].length; i++) {
      if (
        snapshots[0][i] !== snapshots[2][i]
        || snapshots[1][i] !== snapshots[3][i]
        || snapshots[2][i] !== snapshots[4][i]
      ) frameDiff++;
    }
    if (frameDiff < 40) throw new Error(`body draw() barely animates across frames (diff=${frameDiff}px); must animate clearly over time \`t\``);
  } else if (kind === "texture") {
    if (typeof asset.sample !== "function") throw new Error("texture asset must implement `sample(ctx)`");
    if (typeof asset.timeline !== "function") throw new Error("texture asset must implement `timeline(life, revealFrac)`");
    const tl = asset.timeline(0.45, 0.5);
    if (!tl || typeof tl !== "object") throw new Error("timeline() must return an object");
    let hits = 0;
    for (let si = 0; si <= 20; si++) {
      for (let vi = 0; vi <= 10; vi++) {
        const lv = asset.sample({
          s: si / 20, v: vi / 10, rel: si / 20, cross: vi / 10,
          life: 0.45, erode: 0.1, reveal: 1, seed: 101
        });
        if (lv > 0) hits++;
      }
    }
    maxPixels = hits;
    if (hits < 12) throw new Error(`texture sample() produced too few lit samples (${hits})`);
  } else if (kind === "trait") {
    if (typeof asset.apply !== "function") throw new Error("trait asset must implement `apply(surf, ctx, params)`");
    if (!["trail", "surface", "deform", "overlay"].includes(asset.stage)) {
      throw new Error(`trait stage must be trail|surface|deform|overlay, got "${asset.stage}"`);
    }
    const params = {};
    for (const [k, spec] of Object.entries(asset.params || {})) params[k] = spec?.value ?? 1;
    const state = {};
    let maxDiff = 0;
    for (let f = 0; f < 3; f++) {
      surf.clear();
      surf.disk(64, 64, 14, 5, 1, 0);
      surf.computeFields(10);
      const before = surf.level.slice();
      asset.apply(surf, {
        frame: f + 5, life: (f + 1) / 4, impact: f === 1 ? 1 : 0, seed: 101,
        tele: { headX: 74, headY: 64 }, stage: { width: 128, height: 128 },
        element: null, state, rng: mulberry32(101 + f * 79)
      }, params);
      let diff = 0;
      for (let i = 0; i < before.length; i++) if (surf.level[i] !== before[i]) diff++;
      if (diff > maxDiff) maxDiff = diff;
      maxPixels = Math.max(maxPixels, countNonZero());
    }
    if (maxPixels < 16) throw new Error("trait apply() cleared the entire surface");
    if (maxDiff < 12) throw new Error(`trait apply() had almost no visual effect (changed only ${maxDiff} pixels)`);
  } else if (kind === "element") {
    if (typeof asset.decorate !== "function") throw new Error("element asset must implement `decorate(surf, pts, ctx)`");
    let added = 0;
    for (let f = 0; f < 2; f++) {
      surf.clear();
      surf.disk(64, 64, 14, 5, 1, 0);
      surf.computeFields(10);
      const before = countNonZero();
      asset.decorate(surf, surf.edgePoints, {
        frame: f + 5, life: 0.5, impact: 0.5, seed: 101,
        tele: { headX: 74, headY: 64 }, stage: { width: 128, height: 128 },
        rng: mulberry32(31 + f * 97)
      });
      const after = countNonZero();
      added = Math.max(added, after - before);
      maxPixels = Math.max(maxPixels, after);
    }
    if (added < 4) throw new Error(`element decorate() added too few pixels (${added})`);
  } else {
    throw new Error(`Unsupported sandbox kind: ${kind}`);
  }

  let audioPeak = 0;
  let sfxCheck = null;
  if (customAudio && typeof asset.audioFx !== "function") {
    throw new Error("customAudio is enabled: asset must implement `audioFx(L, R, ctx)`");
  }
  if (typeof asset.audioFx === "function") {
    const sr = 44100;
    const durSec = 0.6;
    const n = Math.floor(sr * durSec);
    const L = new Float32Array(n), R = new Float32Array(n);
    const env = new Float32Array(60);
    for (let i = 0; i < env.length; i++) env[i] = Math.sin((i / env.length) * Math.PI);
    asset.audioFx(L, R, {
      sr,
      durationSec: durSec,
      impacts: [{ t: 0.25, strength: 0.9, pan: 0 }],
      peakSec: 0.25,
      env,
      seed: 9173,
      rng: mulberry32(9173),
      params: {}
    });
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) {
        throw new Error(`audioFx() produced NaN/Infinity at sample ${i}`);
      }
      const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (a > audioPeak) audioPeak = a;
    }
    if (audioPeak < 0.008) {
      throw new Error(`audioFx() produced silence (peak=${audioPeak.toFixed(5)})`);
    }
    sfxCheck = auditRenderedAudio(L, R, {
      sr,
      fps: 24,
      telemetry: [{ frame: 6, impact: 0.9, energy: 1 }]
    });
  }

  parentPort.postMessage({
    ok: true,
    meta: {
      id: asset.id,
      type: kind,
      name: asset.name,
      description: asset.description || "",
      archetype: asset.archetype || undefined,
      durationSec: asset.durationSec || undefined,
      stage: asset.stage || undefined,
      audioKit: asset.audioKit || undefined,
      audio: asset.audio || undefined,
      params: asset.params || undefined,
      hasCustomAudio: typeof asset.audioFx === "function",
      audioPeak: Number(audioPeak.toFixed(3)),
      sfxCheck: sfxCheck || undefined,
      spatialMetrics: spatialMetrics || undefined,
      maxPixels
    }
  });
}

run().catch(err => {
  const msg = err?.name && err?.message ? `${err.name}: ${err.message}` : String(err?.message || err);
  parentPort.postMessage({ ok: false, error: msg });
});
