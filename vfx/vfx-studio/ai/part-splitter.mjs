/**
 * Multi-Part VFX Spatiotemporal Contract (`vfx-composite-contract/1`) & Rule-Based Legacy `@section` Splitter.
 * Enables Stage-1 Contract planning (shared anchors, beats, per-part frame windows, zOrder, localBox, audio assignment),
 * Stage-2 Concurrent Sub-Part Generation, and 1-click decomposition of monolithic legacy generated bodies.
 */
import { indexModuleSections } from "./code-indexer.mjs";
import { clamp } from "../sdk/core/math.js";

export const COMPOSITE_CONTRACT_FORMAT = "vfx-composite-contract/1";
export const COMPOSITE_COORD_SPACE = "stage_128";

function sanitizePartRole(raw, idx) {
  const s = String(raw || `part_${idx + 1}`)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || `part_${idx + 1}`;
}

export function inferDefaultZOrder(role = "", name = "", zone = "") {
  const z = String(zone || "").toLowerCase();
  if (z === "ground_back") return 10;
  if (z === "back_aura") return 20;
  if (z === "hero_body") return 30;
  if (z === "impact_flash") return 40;
  if (z === "front_sparks") return 50;

  const key = `${role} ${name}`.toLowerCase();
  if (/ground|floor|sigil|circle|ripple|crack|shadow|rune|阵|地|波纹|裂纹/.test(key)) return 10;
  if (/aura|halo|charge|windup|back|cloud|蓄力|背光|云|气场/.test(key)) return 20;
  if (/impact|core|flash|burst|shock_core|爆核|冲击核|闪光|命中/.test(key)) return 40;
  if (/spark|ember|debris|wake|particle|shard|front|火花|余烬|碎屑|粒子/.test(key)) return 50;
  return 30;
}

export function inferZoneFromZOrder(zOrder = 30) {
  if (zOrder <= 15) return "ground_back";
  if (zOrder <= 25) return "back_aura";
  if (zOrder <= 35) return "hero_body";
  if (zOrder <= 45) return "impact_flash";
  return "front_sparks";
}

export function normalizeContractStageSize(stageSize = null) {
  const clampDim = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 128;
    return Math.max(32, Math.min(512, Math.round(Math.round(n) / 2) * 2));
  };
  return {
    width: clampDim(stageSize?.width),
    height: clampDim(stageSize?.height)
  };
}

function clampAnchorPt(raw, fallback, stageW = 128, stageH = 128) {
  const padX = Math.min(8, Math.floor(stageW * 0.1));
  const padY = Math.min(8, Math.floor(stageH * 0.1));
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return [Math.round(clamp(x, padX, stageW - padX)), Math.round(clamp(y, padY, stageH - padY))];
    }
  }
  return [...fallback];
}

function resolveAnchorCoordinates(anchorRef, anchors, stageW = 128, stageH = 128) {
  const ref = String(anchorRef || "center").toLowerCase();
  if (ref === "origin") return anchors.origin;
  if (ref === "impact" || ref === "impactpoint" || ref === "impact_point") return anchors.impactPoint;
  if (ref === "ground") return [anchors.impactPoint[0], anchors.groundY];
  if (ref === "midline") {
    return [
      Math.round((anchors.origin[0] + anchors.impactPoint[0]) * 0.5),
      Math.round((anchors.origin[1] + anchors.impactPoint[1]) * 0.5)
    ];
  }
  return [Math.round(stageW * 0.5), Math.round(stageH * 0.5)];
}

function clampStageVal(val, min = 4, max = 124) {
  return Math.round(clamp(Number(val), min, max));
}

function clampBounds(raw, fallbackCenter, halfW = 36, halfH = 36, stageW = 128, stageH = 128) {
  const minSpan = Math.min(16, Math.floor(Math.min(stageW, stageH) * 0.3));
  if (Array.isArray(raw) && raw.length >= 4 && raw.every(v => Number.isFinite(Number(v)))) {
    const x0 = clampStageVal(Math.min(Number(raw[0]), Number(raw[2])), 2, stageW - minSpan - 2);
    const y0 = clampStageVal(Math.min(Number(raw[1]), Number(raw[3])), 2, stageH - minSpan - 2);
    const x1 = clampStageVal(Math.max(Number(raw[0]), Number(raw[2])), x0 + minSpan, stageW - 2);
    const y1 = clampStageVal(Math.max(Number(raw[1]), Number(raw[3])), y0 + minSpan, stageH - 2);
    return [x0, y0, x1, y1];
  }
  const cx = fallbackCenter[0], cy = fallbackCenter[1];
  return [
    clampStageVal(cx - halfW, 2, stageW - minSpan - 2),
    clampStageVal(cy - halfH, 2, stageH - minSpan - 2),
    clampStageVal(cx + halfW, minSpan + 2, stageW - 2),
    clampStageVal(cy + halfH, minSpan + 2, stageH - 2)
  ];
}

function inferSpatialMode(part, anchorRef, zOrder, zone, role, name) {
  const explicit = String(part?.spatial?.mode || "").toLowerCase();
  if (explicit === "point" || explicit === "span" || explicit === "plane") return explicit;
  const key = `${role} ${name} ${zone} ${anchorRef}`.toLowerCase();
  if (
    zone === "ground_back" ||
    zOrder <= 15 ||
    anchorRef === "ground" ||
    /ground|floor|sigil|circle|ripple|crack|rune|wave|阵|地|波纹|裂纹|尘浪/.test(key)
  ) {
    return "plane";
  }
  if (
    anchorRef === "midline" ||
    /bolt|beam|laser|sword|blade|slash|fist|punch|pillar|lance|spear|arrow|strike|雷|剑|斩|拳|柱|枪|光束/.test(key)
  ) {
    return "span";
  }
  return "point";
}

function normalizePartSpatial(part, anchorRef, anchors, zOrder, zone, role, name, stageW = 128, stageH = 128) {
  const rawSp = part?.spatial && typeof part.spatial === "object" ? part.spatial : {};
  const mode = inferSpatialMode(part, anchorRef, zOrder, zone, role, name);
  const anchorPt = resolveAnchorCoordinates(anchorRef, anchors, stageW, stageH);
  const center = clampAnchorPt(rawSp.center, anchorPt, stageW, stageH);

  let from = null;
  let to = null;
  if (mode === "span") {
    from = clampAnchorPt(rawSp.from, anchors.origin, stageW, stageH);
    to = clampAnchorPt(rawSp.to, anchors.impactPoint, stageW, stageH);
    // Avoid degenerate zero-length span
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 14) {
      const rad = ((anchors.axisDeg ?? 90) * Math.PI) / 180;
      const dx = Math.cos(rad) * Math.round(stageW * 0.28);
      const dy = Math.sin(rad) * Math.round(stageH * 0.28);
      from = clampAnchorPt([center[0] - dx, center[1] - dy], [Math.round(stageW * 0.5), Math.round(stageH * 0.16)], stageW, stageH);
      to = clampAnchorPt([center[0] + dx, center[1] + dy], [Math.round(stageW * 0.5), Math.round(stageH * 0.78)], stageW, stageH);
    }
    if (!Array.isArray(rawSp.center)) {
      center[0] = Math.round((from[0] + to[0]) * 0.5);
      center[1] = Math.round((from[1] + to[1]) * 0.5);
    }
  }

  let defaultBounds;
  if (mode === "span" && from && to) {
    const padX = Math.max(Math.round(stageW * 0.17), Math.round(Math.abs(to[1] - from[1]) * 0.22));
    const padY = Math.max(Math.round(stageH * 0.14), Math.round(Math.abs(to[0] - from[0]) * 0.22));
    defaultBounds = clampBounds(
      [
        Math.min(from[0], to[0]) - padX,
        Math.min(from[1], to[1]) - padY,
        Math.max(from[0], to[0]) + padX,
        Math.max(from[1], to[1]) + padY
      ],
      center,
      Math.round(stageW * 0.35),
      Math.round(stageH * 0.35),
      stageW,
      stageH
    );
  } else if (mode === "plane") {
    defaultBounds = clampBounds(null, center, Math.round(stageW * 0.38), Math.round(Math.min(stageW, stageH) * 0.2), stageW, stageH);
  } else {
    const lbW = Number(part?.localBox?.width || Math.round(stageW * 0.56)) * 0.5;
    const lbH = Number(part?.localBox?.height || Math.round(stageH * 0.56)) * 0.5;
    defaultBounds = clampBounds(null, center, clamp(lbW, 18, Math.round(stageW * 0.44)), clamp(lbH, 18, Math.round(stageH * 0.44)), stageW, stageH);
  }

  const bounds = Array.isArray(rawSp.bounds) && rawSp.bounds.length >= 4
    ? clampBounds(rawSp.bounds, center, Math.round(stageW * 0.3), Math.round(stageH * 0.3), stageW, stageH)
    : defaultBounds;

  const aspectRatio = Number.isFinite(Number(rawSp.aspectRatio))
    ? Number(clamp(Number(rawSp.aspectRatio), 0.25, 3.0).toFixed(2))
    : (mode === "plane" ? 0.42 : 1);

  const facingDeg = Number.isFinite(Number(rawSp.facingDeg))
    ? Math.round(clamp(Number(rawSp.facingDeg), -180, 180))
    : (mode === "plane" ? 0 : anchors.axisDeg);

  let contactNote = String(rawSp.contactNote || "").trim();
  if (!contactNote) {
    if (mode === "span" && from && to) {
      contactNote = `主体从 [${from[0]},${from[1]}] 贯穿至终点 [${to[0]},${to[1]}]，终点精准对接命中点 [${anchors.impactPoint[0]},${anchors.impactPoint[1]}]`;
    } else if (mode === "plane") {
      contactNote = `以绝对坐标 [${center[0]},${center[1]}] 为中心直接绘制 ry=rx*${aspectRatio} 透视平面，禁止依赖外层压扁`;
    } else {
      contactNote = `围绕绝对坐标 [${center[0]},${center[1]}] 局部爆发，与同组锚点精准对齐`;
    }
  }

  return {
    mode,
    center,
    ...(from && to ? { from, to } : {}),
    bounds,
    aspectRatio,
    facingDeg,
    contactNote
  };
}

const KNOWN_PALETTE_IDS = new Set([
  "mono", "azure", "aurum", "crimson", "jade", "amethyst", "ink",
  "elem_fire", "elem_ice", "elem_thunder", "elem_venom", "elem_void", "elem_holy"
]);

/**
 * Resolve the best 7-step palette ID for a generated composite:
 * Priority 1: Explicit color / element keywords in user prompt (outside `@mentions`).
 * Priority 2: Explicit `@referenced` card's default `paletteId` (e.g., `@剑` -> `elem_holy`).
 * Priority 3: Stage 1 LLM contract `paletteId` (if valid and non-mono).
 * Fallback: `"azure"`.
 */
export function inferPromptPaletteId(prompt = "", contractPaletteId = "", cardPaletteIds = []) {
  const cleanPrompt = String(prompt || "")
    .replace(/@[a-zA-Z0-9_\u4e00-\u9fa5-]+/g, " ")
    .toLowerCase();

  if (/紫.*雷|雷.*紫|高压雷|天雷|雷电|闪电|电弧|lightning|thunder|volt/.test(cleanPrompt)) return "elem_thunder";
  if (/虚空|深渊|黑曜|坍缩|void|abyss|eclipse/.test(cleanPrompt)) return "elem_void";
  if (/紫|幽紫|紫晶|奥术|秘法|purple|violet|amethyst|arcane/.test(cleanPrompt)) return "amethyst";
  if (/烈焰|火焰|熔岩|赤莲|龙炎|灼烧|炎|火|fire|flame|inferno/.test(cleanPrompt)) return "elem_fire";
  if (/猩红|绯红|血色|赤红|血|红|crimson|blood|scarlet|red/.test(cleanPrompt)) return "crimson";
  if (/寒冰|冰霜|极寒|冻|冰|霜|雪|ice|frost|freeze|glacial/.test(cleanPrompt)) return "elem_ice";
  if (/剧毒|毒雾|酸腐|毒|venom|poison|toxic/.test(cleanPrompt)) return "elem_venom";
  if (/青玉|翠绿|风刃|疾风|治愈|绿|jade|emerald|wind|heal|green/.test(cleanPrompt)) return "jade";
  if (/圣辉|圣光|神圣|圣金|神辉|holy|divine|sacred/.test(cleanPrompt)) return "elem_holy";
  if (/鎏金|黄金|金色|金光|金|gold|aurum/.test(cleanPrompt)) return "aurum";
  if (/水墨|黑白|墨色|墨|ink/.test(cleanPrompt)) return "ink";
  if (/霁蓝|钢蓝|天蓝|湛蓝|蓝|青蓝|azure|blue|cyan/.test(cleanPrompt)) return "azure";

  for (const pid of cardPaletteIds || []) {
    if (pid && KNOWN_PALETTE_IDS.has(pid) && pid !== "mono") return pid;
  }
  if (contractPaletteId && KNOWN_PALETTE_IDS.has(contractPaletteId) && contractPaletteId !== "mono") {
    return contractPaletteId;
  }
  return "azure";
}

function inferPartLifecyclePhase(part, beats) {
  const key = `${part?.role || ""} ${part?.name || ""} ${part?.zone || ""}`.replace(/_/g, " ").toLowerCase();
  if (
    /\b(?:charge|gather|anticipation|windup|pre_flash|sheath|draw_glint|draw_anticipation|sigil|rune|circle|telegraph|lock|border|fill_pulse)\b/.test(key) ||
    /蓄力|聚气|起势|拔刀|寒芒|预警|法阵|预闪/.test(key)
  ) {
    return "anticipation";
  }
  if (
    part?.zone === "ground_back" ||
    part?.zone === "impact_flash" ||
    part?.zone === "front_sparks" ||
    /\b(?:impact|ripple|shock|shockwave|burst|dissolve|ember|ash|smoke|shatter|rift|spark|debris|aftermath|dust)\b/.test(key) ||
    /消散|气浪|波纹|冲击|爆裂|受击|余烬|灰烬|烟|碎晶|裂隙|地环/.test(key)
  ) {
    return "dissipation";
  }
  if (part?.zone === "back_aura" && Number(part?.frameStart || 0) <= (beats?.anticipationFrame ?? 2) + 1) {
    return "anticipation";
  }
  return "process";
}

/**
 * Bind each composite contract sub-part to a single focused `sourceCardId` based on explicit `@mentions`
 * and VFX lifecycle phases (`anticipation` -> windup parts, `process` -> hero parts, `dissipation` -> aftermath parts).
 */
export function bindCardsToContractParts(parts = [], beats = null, matchedCards = [], getCardFn = null, { referenceFidelity = 70 } = {}) {
  if (!Array.isArray(parts) || !parts.length || !Array.isArray(matchedCards) || !matchedCards.length) {
    return parts;
  }
  const fid = Number.isFinite(Number(referenceFidelity)) ? Number(referenceFidelity) : 70;
  const explicitEntries = matchedCards.filter(c => c?.explicit);
  // Creative mode (<=34%): never auto-bind implicit cards; only keep weak inspiration for explicit @mentions
  const pool = explicitEntries.length
    ? explicitEntries
    : (fid <= 34 ? [] : matchedCards.slice(0, fid >= 75 ? 2 : 1));
  const loaded = pool
    .map(mc => {
      const full = typeof getCardFn === "function" ? getCardFn(mc.id) : null;
      return full ? { ...full, explicit: Boolean(mc.explicit) } : { ...mc };
    })
    .filter(c => c && c.id);

  if (!loaded.length) return parts;
  const validIds = new Set(loaded.map(c => c.id));

  // Single explicit card (e.g. `@剑`): bind every part to this card so all parts inherit its full design & helpers
  if (loaded.length === 1) {
    const onlyId = loaded[0].id;
    return parts.map(p => ({
      ...p,
      sourceCardId: (p.sourceCardId && validIds.has(p.sourceCardId)) ? p.sourceCardId : onlyId
    }));
  }

  // Multiple explicit cards: map by lifecycle phase first (anticipation / process / dissipation / composite)
  const byPhase = { anticipation: null, process: null, dissipation: null, composite: null };
  for (const c of loaded) {
    const ph = c.phase || "process";
    if (!byPhase[ph]) byPhase[ph] = c;
  }

  return parts.map(p => {
    if (p.sourceCardId && validIds.has(p.sourceCardId)) return p;
    // Exact role match inside a card's own topology parts wins immediately
    const exactRoleCard = loaded.find(c =>
      Array.isArray(c.topology?.parts) && c.topology.parts.some(tp => tp.role === p.role)
    );
    if (exactRoleCard) return { ...p, sourceCardId: exactRoleCard.id };

    const partPhase = inferPartLifecyclePhase(p, beats);
    const chosen = byPhase[partPhase] || byPhase.composite || byPhase.process || loaded[0];
    return { ...p, sourceCardId: chosen?.id || null };
  });
}

export function buildCompositeContractPromptSchema(stageSize = null) {
  const { width: W, height: H } = normalizeContractStageSize(stageSize);
  const coordSpace = W === 128 && H === 128 ? COMPOSITE_COORD_SPACE : `stage_${W}x${H}`;
  const cx = Math.round(W * 0.5);
  const topY = Math.round(H * 0.09);
  const impY = Math.round(H * 0.78);
  const gndY = Math.round(H * 0.80);
  const bX0 = Math.max(4, Math.round(W * 0.11));
  const bX1 = Math.min(W - 4, Math.round(W * 0.89));
  const bY0 = Math.max(4, Math.round(gndY - Math.min(W, H) * 0.18));
  const bY1 = Math.min(H - 4, Math.round(gndY + Math.min(W, H) * 0.18));
  return `{
  "format": "${COMPOSITE_CONTRACT_FORMAT}",
  "coordSpace": "${coordSpace}",
  "stage": { "width": ${W}, "height": ${H} },
  "name": "中文复合特效总名",
  "category": "attack|impact|status",
  "fps": 24,
  "totalFrames": 24,
  "paletteId": "azure|elem_fire|elem_thunder|elem_ice|amethyst|jade|elem_holy|crimson|aurum",
  "anchors": {
    "origin": [${cx}, ${topY}],
    "impactPoint": [${cx}, ${impY}],
    "groundY": ${gndY},
    "axisDeg": 90
  },
  "beats": {
    "anticipationFrame": 2,
    "impactFrame": 8,
    "dissipateFrame": 22
  },
  "parts": [
    {
      "role": "ground_ripple",
      "name": "地面扩散波纹",
      "sourceCardId": "shockwave",
      "description": "在地面绝对坐标 [${cx},${gndY}] 直接绘制 ry=rx*0.42 透视气浪环",
      "zOrder": 10,
      "zone": "ground_back|back_aura|hero_body|impact_flash|front_sparks",
      "frameStart": 6,
      "peakFrame": 10,
      "frameEnd": 23,
      "anchorRef": "origin|impactPoint|ground|midline|center",
      "spatial": {
        "mode": "plane|span|point",
        "center": [${cx}, ${gndY}],
        "from": [${cx}, ${topY}],
        "to": [${cx}, ${impY}],
        "bounds": [${bX0}, ${bY0}, ${bX1}, ${bY1}],
        "aspectRatio": 0.42,
        "facingDeg": 0,
        "contactNote": "以 [${cx},${gndY}] 为中心承接主攻击终点，内部直接按 ry=rx*0.42 画透视椭圆"
      },
      "audioMaterial": "steel|lightning|impact|wind|fire|arcane|ice",
      "isPrimaryAudio": false
    }
  ]
}`;
}

export function normalizeBlueprintPart(
  part,
  idx,
  totalParts = 1,
  totalFrames = 24,
  anchors = null,
  beats = null,
  fps = 24,
  stageW = 128,
  stageH = 128
) {
  const safeAnchors = anchors || {
    origin: [Math.round(stageW * 0.5), Math.round(stageH * 0.18)],
    impactPoint: [Math.round(stageW * 0.5), Math.round(stageH * 0.72)],
    groundY: Math.round(stageH * 0.76),
    axisDeg: 90,
    directionVec: [0, 1]
  };
  const safeBeats = beats || { anticipationFrame: 2, impactFrame: Math.min(8, totalFrames - 4), dissipateFrame: totalFrames - 2 };
  const role = sanitizePartRole(part?.role, idx);
  const name = String(part?.name || `子部件 ${idx + 1}`).trim();
  const maxFrameIdx = Math.max(4, totalFrames - 1);

  const rawStart = Number.isFinite(Number(part?.frameStart)) ? Math.round(Number(part.frameStart)) : 0;
  const fStart = clamp(rawStart, 0, Math.max(0, maxFrameIdx - 2));
  const rawEnd = Number.isFinite(Number(part?.frameEnd)) ? Math.round(Number(part.frameEnd)) : maxFrameIdx;
  const fEnd = clamp(rawEnd, fStart + 2, maxFrameIdx);
  const defaultPeak = clamp(
    safeBeats.impactFrame >= fStart && safeBeats.impactFrame <= fEnd
      ? safeBeats.impactFrame
      : Math.round(fStart + (fEnd - fStart) * 0.38),
    fStart + 1,
    Math.max(fStart + 1, fEnd - 1)
  );
  const rawPeak = Number.isFinite(Number(part?.peakFrame)) ? Math.round(Number(part.peakFrame)) : defaultPeak;
  const peakFrame = clamp(rawPeak, fStart, fEnd);
  const peakU = Number(clamp((peakFrame - fStart) / Math.max(1, fEnd - fStart), 0.14, 0.86).toFixed(3));
  const durationSec = Number(clamp((fEnd - fStart + 1) / Math.max(12, fps), 0.2, 4.0).toFixed(2));

  const zOrder = Number.isFinite(Number(part?.zOrder))
    ? clamp(Math.round(Number(part.zOrder)), 0, 100)
    : inferDefaultZOrder(role, name, part?.zone);
  const zone = String(part?.zone || inferZoneFromZOrder(zOrder));

  const anchorRef = String(
    part?.anchorRef ||
      (zOrder <= 15 ? "ground" : zOrder >= 40 ? "impactPoint" : "midline")
  );
  const spatial = normalizePartSpatial(part, anchorRef, safeAnchors, zOrder, zone, role, name, stageW, stageH);
  const localBox = {
    width: Math.max(24, spatial.bounds[2] - spatial.bounds[0]),
    height: Math.max(24, spatial.bounds[3] - spatial.bounds[1])
  };

  return {
    role,
    name,
    description: String(part?.description || name || "独立特效子部件").trim(),
    zOrder,
    zone,
    frameStart: fStart,
    peakFrame,
    frameEnd: fEnd,
    peakU,
    durationSec,
    fitToWindow: true,
    anchorRef,
    spatial,
    localBox,
    audioMaterial: String(part?.audioMaterial || part?.material || "impact").trim(),
    isPrimaryAudio: Boolean(part?.isPrimaryAudio),
    sourceCardId: part?.sourceCardId ? String(part.sourceCardId).trim() : null,
    // In stage_128 unified coordinate space, defaultTransform is STRICTLY identity (zero double-offset, zero double-squash)
    // with pivot anchored to the part's spatial center for clean future Gizmo scaling/rotation.
    defaultTransform: {
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotationDeg: 0,
      pivotX: spatial.center[0],
      pivotY: spatial.center[1],
      flipX: false,
      flipY: false
    },
    paletteId: part?.paletteId || null,
    index: idx,
    totalParts
  };
}

/**
 * Normalize raw LLM or heuristic composite blueprint into a strict `vfx-composite-contract/1` (`stage_128`) object:
 * - Clamps shared stage anchors, derived directionVec, & beat frames
 * - Normalizes every part's absolute 128x128 `spatial` specification (`point` / `span` / `plane`)
 * - Guarantees identity `defaultTransform` (preventing double-offset & double-squash) with centroid pivot
 * - Sorts parts stably by `zOrder` ascending (back -> hero -> front)
 * - Guarantees strictly 1 primary audio part (`isPrimaryAudio: true`)
 */
function scale128BlueprintToStage(raw, stageW, stageH) {
  if (!raw || (stageW === 128 && stageH === 128)) return raw;
  const sx = x => Math.round((Number(x) / 128) * stageW);
  const sy = y => Math.round((Number(y) / 128) * stageH);
  const scalePt = pt => (Array.isArray(pt) && pt.length >= 2 ? [sx(pt[0]), sy(pt[1])] : pt);
  const scaleBounds = b => (Array.isArray(b) && b.length >= 4 ? [sx(b[0]), sy(b[1]), sx(b[2]), sy(b[3])] : b);
  return {
    ...raw,
    stage: { width: stageW, height: stageH },
    anchors: raw.anchors
      ? {
          ...raw.anchors,
          origin: scalePt(raw.anchors.origin),
          impactPoint: scalePt(raw.anchors.impactPoint),
          groundY: raw.anchors.groundY != null ? sy(raw.anchors.groundY) : undefined
        }
      : raw.anchors,
    parts: (raw.parts || []).map(p => ({
      ...p,
      spatial: p.spatial
        ? {
            ...p.spatial,
            center: scalePt(p.spatial.center),
            from: scalePt(p.spatial.from),
            to: scalePt(p.spatial.to),
            bounds: scaleBounds(p.spatial.bounds)
          }
        : p.spatial
    }))
  };
}

export function normalizeCompositeContract(raw, { prompt = "", source = "llm_blueprint", fallbackPalette = "azure", stageSize = null } = {}) {
  const stage = normalizeContractStageSize(stageSize || raw?.stage);
  const stageW = stage.width;
  const stageH = stage.height;
  const coordSpace = stageW === 128 && stageH === 128 ? COMPOSITE_COORD_SPACE : `stage_${stageW}x${stageH}`;
  const fps = clamp(Math.round(Number(raw?.fps || 24)), 12, 60);
  const derivedFrames = Number.isFinite(Number(raw?.totalFrames))
    ? Math.round(Number(raw.totalFrames))
    : Math.round(clamp(Number(raw?.durationSec || 1.0), 0.45, 3.0) * fps);
  const totalFrames = clamp(derivedFrames, 14, 60);

  const rawAnchors = raw?.anchors || {};
  const origin = clampAnchorPt(rawAnchors.origin, [Math.round(stageW * 0.5), Math.round(stageH * 0.14)], stageW, stageH);
  const impactPoint = clampAnchorPt(rawAnchors.impactPoint, [Math.round(stageW * 0.5), Math.round(stageH * 0.76)], stageW, stageH);
  const groundY = Math.round(clamp(Number(rawAnchors.groundY ?? Math.max(impactPoint[1], Math.round(stageH * 0.78))), Math.round(stageH * 0.12), stageH - 8));
  const vecDx = impactPoint[0] - origin[0];
  const vecDy = impactPoint[1] - origin[1];
  const vecLen = Math.hypot(vecDx, vecDy);
  const derivedAxisDeg = vecLen >= 4
    ? Math.round((Math.atan2(vecDy, vecDx) * 180) / Math.PI)
    : 0;
  const axisDeg = Number.isFinite(Number(rawAnchors.axisDeg))
    ? Math.round(clamp(Number(rawAnchors.axisDeg), -180, 180))
    : derivedAxisDeg;
  const rad = (axisDeg * Math.PI) / 180;
  const directionVec = vecLen >= 4
    ? [Number((vecDx / vecLen).toFixed(3)), Number((vecDy / vecLen).toFixed(3))]
    : [Number(Math.cos(rad).toFixed(3)), Number(Math.sin(rad).toFixed(3))];
  const anchors = { origin, impactPoint, groundY, axisDeg, directionVec };

  const rawBeats = raw?.beats || {};
  const anticipationFrame = clamp(
    Math.round(Number(rawBeats.anticipationFrame ?? Math.min(3, Math.floor(totalFrames * 0.12)))),
    0,
    Math.max(1, totalFrames - 6)
  );
  const impactFrame = clamp(
    Math.round(Number(rawBeats.impactFrame ?? Math.round(totalFrames * 0.35))),
    anticipationFrame + 1,
    Math.max(anticipationFrame + 1, totalFrames - 3)
  );
  const dissipateFrame = clamp(
    Math.round(Number(rawBeats.dissipateFrame ?? totalFrames - 2)),
    impactFrame + 2,
    totalFrames - 1
  );
  const beats = { anticipationFrame, impactFrame, dissipateFrame };

  const rawParts = Array.isArray(raw?.parts) && raw.parts.length ? raw.parts.slice(0, 4) : [];
  const normalizedParts = rawParts
    .map((p, i, arr) => normalizeBlueprintPart(p, i, arr.length, totalFrames, anchors, beats, fps, stageW, stageH))
    .map((p, origIdx) => ({ p, origIdx }))
    .sort((a, b) => (a.p.zOrder - b.p.zOrder) || (a.origIdx - b.origIdx))
    .map((x, idx, arr) => ({ ...x.p, index: idx, totalParts: arr.length }));

  // Enforce strictly ONE primary audio owner across the composite
  if (normalizedParts.length > 0) {
    let primaryIdx = normalizedParts.findIndex(p => p.isPrimaryAudio);
    if (primaryIdx < 0) {
      primaryIdx = normalizedParts.findIndex(p => p.zOrder >= 26 && p.zOrder <= 42);
    }
    if (primaryIdx < 0) primaryIdx = Math.floor(normalizedParts.length * 0.5);
    for (let i = 0; i < normalizedParts.length; i++) {
      normalizedParts[i].isPrimaryAudio = i === primaryIdx;
    }
  }

  return {
    format: COMPOSITE_CONTRACT_FORMAT,
    coordSpace,
    stage,
    source: raw?.source || source,
    name: String(raw?.name || prompt.slice(0, 20) || "AI 复合特效").trim(),
    category: String(raw?.category || "attack"),
    fps,
    totalFrames,
    durationSec: Number((totalFrames / fps).toFixed(2)),
    paletteId: raw?.paletteId || fallbackPalette,
    elements: Array.isArray(raw?.elements) ? raw.elements : [],
    anchors,
    beats,
    parts: normalizedParts
  };
}

export function buildSinglePartContract({
  prompt = "",
  name = "复合特效主体",
  role = "hero_core",
  paletteId = "azure",
  totalFrames = 24,
  fps = 24,
  audioMaterial = "impact",
  stageSize = null
} = {}) {
  const stage = normalizeContractStageSize(stageSize);
  const cx = Math.round(stage.width * 0.5);
  const cy = Math.round(stage.height * 0.5);
  return normalizeCompositeContract(
    {
      name,
      category: "attack",
      fps,
      totalFrames,
      paletteId,
      stage,
      anchors: { origin: [cx, Math.round(stage.height * 0.25)], impactPoint: [cx, cy], groundY: Math.round(stage.height * 0.72), axisDeg: 0 },
      beats: {
        anticipationFrame: 2,
        impactFrame: Math.round(totalFrames * 0.36),
        dissipateFrame: totalFrames - 2
      },
      parts: [
        {
          role,
          name,
          description: prompt || name,
          zOrder: 30,
          zone: "hero_body",
          frameStart: 0,
          peakFrame: Math.round(totalFrames * 0.36),
          frameEnd: totalFrames - 1,
          anchorRef: "center",
          spatial: {
            mode: "point",
            center: [cx, cy],
            bounds: [Math.max(4, Math.round(stage.width * 0.08)), Math.max(4, Math.round(stage.height * 0.08)), Math.min(stage.width - 4, Math.round(stage.width * 0.92)), Math.min(stage.height - 4, Math.round(stage.height * 0.92))],
            aspectRatio: 1,
            facingDeg: 0,
            contactNote: `围绕 ${stage.width}x${stage.height} 舞台中央 [${cx},${cy}] 完整绘制主剪影`
          },
          audioMaterial,
          isPrimaryAudio: true
        }
      ]
    },
    { prompt, source: "single_part_contract", fallbackPalette: paletteId, stageSize: stage }
  );
}

/**
 * Parse Stage-1 Contract JSON returned by LLM, or build deterministic `vfx-composite-contract/1`
 * from matched `.vfxcard` topology / prompt heuristics.
 */
export function parseOrBuildBlueprint({ rawText = "", prompt = "", matchedCards = [], getCardFn = null, referenceFidelity = 70, stageSize = null } = {}) {
  const stage = normalizeContractStageSize(stageSize);
  let parsed = null;
  if (rawText) {
    // Strip any <thinking>...</thinking> wrapper before JSON extraction
    const stripped = String(rawText).replace(/<thinking>[\s\S]*?<\/thinking>/gi, "").trim();
    const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonCandidate = fenced ? fenced[1] : stripped;
    const braceStart = jsonCandidate.indexOf("{");
    const braceEnd = jsonCandidate.lastIndexOf("}");
    if (braceStart >= 0 && braceEnd > braceStart) {
      try {
        parsed = JSON.parse(jsonCandidate.slice(braceStart, braceEnd + 1));
      } catch {}
    }
  }

  const cardPaletteIds = [];
  if (getCardFn && Array.isArray(matchedCards)) {
    const ordered = [...matchedCards].sort((a, b) => Number(Boolean(b?.explicit)) - Number(Boolean(a?.explicit)));
    for (const mc of ordered) {
      const full = getCardFn(mc.id);
      if (full?.paletteId) cardPaletteIds.push(full.paletteId);
    }
  }

  const finalize = contract => {
    const boundParts = bindCardsToContractParts(contract.parts, contract.beats, matchedCards, getCardFn, { referenceFidelity });
    const resolvedPalette = inferPromptPaletteId(prompt, contract.paletteId, cardPaletteIds);
    return {
      ...contract,
      paletteId: resolvedPalette,
      parts: boundParts
    };
  };

  if (parsed && Array.isArray(parsed.parts) && parsed.parts.length >= 1) {
    return finalize(normalizeCompositeContract(parsed, { prompt, source: "llm_blueprint", stageSize: stage }));
  }

  // Fallback 1: check matched card topology (preserving exact beats, anchors, peakFrames, zOrders)
  if (getCardFn && matchedCards?.length) {
    for (const mc of matchedCards) {
      const full = getCardFn(mc.id);
      if (full?.topology?.parts?.length >= 2) {
        return finalize(
          normalizeCompositeContract(
            scale128BlueprintToStage(
              {
                name: `${prompt.slice(0, 18) || full.name}`,
                category: full.category || "attack",
                totalFrames: full.topology.totalFrames || 24,
                fps: full.topology.fps || 24,
                paletteId: full.paletteId || "azure",
                anchors: full.topology.anchors || { origin: [64, 18], impactPoint: [64, 86], groundY: 90, axisDeg: 90 },
                beats: full.topology.beats || { anticipationFrame: 2, impactFrame: 10, dissipateFrame: 22 },
                parts: full.topology.parts.slice(0, 4).map(p => ({
                  ...p,
                  sourceCardId: full.id,
                  description: p.description || `${prompt} 中的【${p.name}】独立子层`
                }))
              },
              stage.width,
              stage.height
            ),
            { prompt, source: "card_topology", stageSize: stage }
          )
        );
      }
    }
  }

  // Fallback 2: prompt keyword multi-part split in unified stage_128 coordinates
  const pLower = String(prompt || "").toLowerCase();
  const hasGroundRipple = /地面|波纹|冲击波|震地|气浪|裂地|法阵|ripple|shock|ground|sigil/.test(pLower);
  const hasAirStrike = /闪电|天雷|落雷|剑|劈|坠|柱|meteor|strike|lightning|sword/.test(pLower);
  const hasHorizontalPunch = /重拳|直拳|拳|冲击拳|突刺|长枪|冲锋|fist|punch|thrust/.test(pLower);

  const fallbackRaw = hasHorizontalPunch
    ? {
        name: prompt.slice(0, 20) || "破空重拳复合特效",
        category: "attack",
        fps: 24,
        totalFrames: 24,
        anchors: { origin: [24, 64], impactPoint: [92, 64], groundY: 98, axisDeg: 0 },
        beats: { anticipationFrame: 2, impactFrame: 8, dissipateFrame: 22 },
        parts: [
          {
            role: "charge_core",
            name: "蓄力聚气核",
            description: `${prompt} 在起始位置 [24,64] 向内坍缩聚气`,
            zOrder: 20,
            zone: "back_aura",
            frameStart: 0,
            peakFrame: 5,
            frameEnd: 10,
            anchorRef: "origin",
            spatial: {
              mode: "point",
              center: [28, 64],
              bounds: [8, 36, 56, 92],
              aspectRatio: 1,
              facingDeg: 0,
              contactNote: "聚气核中心位于拳路起点 [28,64]，为重拳出拳提供起手蓄力"
            },
            audioMaterial: "arcane",
            isPrimaryAudio: false
          },
          {
            role: "fist_core",
            name: "破空前冲重拳",
            description: `${prompt} 自 [24,64] 水平向右高速突进至拳面命中点 [92,64]`,
            zOrder: 30,
            zone: "hero_body",
            frameStart: 2,
            peakFrame: 8,
            frameEnd: 16,
            anchorRef: "midline",
            spatial: {
              mode: "span",
              center: [58, 64],
              from: [24, 64],
              to: [92, 64],
              bounds: [14, 34, 102, 94],
              aspectRatio: 1,
              facingDeg: 0,
              contactNote: "重拳从左 [24,64] 水平冲向右 [92,64]，峰值时拳面精准触达 [92,64]"
            },
            audioMaterial: "impact",
            isPrimaryAudio: true
          },
          {
            role: "mach_cone",
            name: "竖立音障激波环",
            description: `${prompt} 在拳面命中点 [88,64] 爆开的竖向椭圆音障锥（短横长竖 rx<ry 垂直于水平拳路）`,
            zOrder: 40,
            zone: "impact_flash",
            frameStart: 6,
            peakFrame: 9,
            frameEnd: 21,
            anchorRef: "impactPoint",
            spatial: {
              mode: "point",
              center: [88, 64],
              bounds: [60, 22, 118, 106],
              aspectRatio: 2.2,
              facingDeg: 0,
              contactNote: "以拳面 [88,64] 为中心绘制短横长竖 (ry > rx) 的马赫激波环，垂直包裹水平拳路"
            },
            audioMaterial: "wind",
            isPrimaryAudio: false
          }
        ]
      }
    : hasGroundRipple && hasAirStrike
      ? {
          name: prompt.slice(0, 20) || "复合打击特效",
          category: "attack",
          fps: 24,
          totalFrames: 24,
          anchors: { origin: [64, 12], impactPoint: [64, 90], groundY: 92, axisDeg: 90 },
          beats: { anticipationFrame: 2, impactFrame: 7, dissipateFrame: 22 },
          parts: [
            {
              role: "ground_ripple",
              name: "地面扩散波纹",
              description: `${prompt} 轰击地面 [64,92] 产生的透视冲击波纹与裂纹（直接按 ry=rx*0.42 在 [64,92] 绘制）`,
              zOrder: 10,
              zone: "ground_back",
              frameStart: 6,
              peakFrame: 10,
              frameEnd: 23,
              anchorRef: "ground",
              spatial: {
                mode: "plane",
                center: [64, 92],
                bounds: [12, 70, 116, 114],
                aspectRatio: 0.42,
                facingDeg: 0,
                contactNote: "直接以 [64,92] 为中心绘制 ry=rx*0.42 透视地面波纹，精准承接主攻击落点"
              },
              audioMaterial: "impact",
              isPrimaryAudio: false
            },
            {
              role: "primary_strike",
              name: "主攻击打击主体",
              description: `${prompt} 从天顶 [64,10] 垂直贯穿至着地点 [64,90] 的主力打击光束/武器/雷柱`,
              zOrder: 30,
              zone: "hero_body",
              frameStart: 0,
              peakFrame: 7,
              frameEnd: 17,
              anchorRef: "midline",
              spatial: {
                mode: "span",
                center: [64, 50],
                from: [64, 10],
                to: [64, 90],
                bounds: [30, 6, 98, 94],
                aspectRatio: 1,
                facingDeg: 90,
                contactNote: "从 [64,10] 垂直延伸至末端 [64,90]，末端精准落入地面波纹中心"
              },
              audioMaterial: /雷|电|lightning/.test(pLower) ? "lightning" : "steel",
              isPrimaryAudio: true
            },
            {
              role: "impact_core",
              name: "着地爆裂火花核",
              description: `${prompt} 在命中点 [64,90] 瞬爆的高亮星芒与飞溅火星`,
              zOrder: 45,
              zone: "impact_flash",
              frameStart: 6,
              peakFrame: 8,
              frameEnd: 18,
              anchorRef: "impactPoint",
              spatial: {
                mode: "point",
                center: [64, 90],
                bounds: [28, 58, 100, 116],
                aspectRatio: 1,
                facingDeg: 0,
                contactNote: "爆裂核心中心严格锁定着地点 [64,90]，与主攻击末端及地面波纹中心三点重合"
              },
              audioMaterial: "impact",
              isPrimaryAudio: false
            }
          ]
        }
      : {
          name: prompt.slice(0, 20) || "复合爆发特效",
          category: "attack",
          fps: 24,
          totalFrames: 24,
          anchors: { origin: [64, 34], impactPoint: [64, 68], groundY: 92, axisDeg: 90 },
          beats: { anticipationFrame: 2, impactFrame: 8, dissipateFrame: 22 },
          parts: [
            {
              role: "hero_core",
              name: "核心爆发主体",
              description: `${prompt} 在舞台中心 [64,64] 的主力核心轮廓与主动态`,
              zOrder: 30,
              zone: "hero_body",
              frameStart: 0,
              peakFrame: 8,
              frameEnd: 19,
              anchorRef: "center",
              spatial: {
                mode: "point",
                center: [64, 64],
                bounds: [14, 14, 114, 114],
                aspectRatio: 1,
                facingDeg: 0,
                contactNote: "围绕共享舞台中心 [64,64] 构建饱满核心轮廓"
              },
              audioMaterial: "impact",
              isPrimaryAudio: true
            },
            {
              role: "wake_embers",
              name: "余波余烬层",
              description: `${prompt} 围绕核心 [64,68] 伴随扩散的环带、残影与散射火花`,
              zOrder: 45,
              zone: "front_sparks",
              frameStart: 5,
              peakFrame: 11,
              frameEnd: 23,
              anchorRef: "impactPoint",
              spatial: {
                mode: "point",
                center: [64, 68],
                bounds: [16, 22, 112, 114],
                aspectRatio: 1,
                facingDeg: 0,
                contactNote: "围绕命中点 [64,68] 向外飞散余烬与扩散环"
              },
              audioMaterial: "wind",
              isPrimaryAudio: false
            }
          ]
        };

  return finalize(
    normalizeCompositeContract(scale128BlueprintToStage(fallbackRaw, stage.width, stage.height), {
      prompt,
      source: "heuristic_blueprint",
      stageSize: stage
    })
  );
}

/**
 * Extract body meta defaults + draw body internals to enable clean `@section` splitting
 * of legacy single-file generated body scripts.
 */
function findDrawBodyRange(lines) {
  const sections = indexModuleSections(lines.join("\n"));
  const drawSec = sections.find(s => s.kind === "draw");
  if (!drawSec) return null;
  const headerLines = lines.slice(0, drawSec.startLine - 1);
  const drawLines = lines.slice(drawSec.startLine - 1, drawSec.endLine);
  const tailLines = lines.slice(drawSec.endLine);
  const openBraceIdx = drawLines.findIndex(l => l.includes("{"));
  if (openBraceIdx < 0) return null;

  let closeLineIdx = drawLines.length - 1;
  while (closeLineIdx > openBraceIdx && !drawLines[closeLineIdx].includes("}")) closeLineIdx--;
  const innerLines = drawLines.slice(openBraceIdx + 1, closeLineIdx);
  return { headerLines, drawOpenLine: drawLines[openBraceIdx], innerLines, tailLines };
}

/**
 * Split a legacy monolithic `body` module source into 2..4 independent sub-part modules
 * by `@section <role>` markers inside `draw(surf, t)`.
 */
export function splitBodySourceIntoParts({
  source,
  baseId = "split_vfx",
  baseName = "拆分特效",
  defaultPalette = "azure",
  durationSec = 1.0
}) {
  const lines = String(source || "").split(/\r?\n/);
  const parsed = findDrawBodyRange(lines);
  if (!parsed) {
    throw Object.assign(new Error("无法解析源码中的 draw(surf, t) 主体结构"), { status: 400 });
  }

  const { headerLines, innerLines, tailLines } = parsed;

  const sectionMarkers = [];
  for (let i = 0; i < innerLines.length; i++) {
    const m = innerLines[i].match(/\/\/\s*@section\s+([a-zA-Z0-9_\u4e00-\u9fa5-]+)/i);
    if (m) {
      sectionMarkers.push({ lineIdx: i, rawName: m[1] });
    }
  }

  let rawSections = [];
  if (sectionMarkers.length >= 2) {
    const setupLines = innerLines.slice(0, sectionMarkers[0].lineIdx);
    for (let k = 0; k < sectionMarkers.length; k++) {
      const start = sectionMarkers[k].lineIdx;
      const end = k + 1 < sectionMarkers.length ? sectionMarkers[k + 1].lineIdx : innerLines.length;
      let block = innerLines.slice(start, end);
      block = block.filter(ln => !/^\s*return\s+\{/.test(ln));
      const role = sanitizePartRole(sectionMarkers[k].rawName, k);
      rawSections.push({
        role,
        name: `${baseName} · ${sectionMarkers[k].rawName}`,
        zOrder: inferDefaultZOrder(role, sectionMarkers[k].rawName),
        setupLines,
        bodyLines: block,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64 }
      });
    }
  } else {
    const cleanInner = innerLines.filter(ln => !/^\s*return\s+\{/.test(ln));
    const ringLineIdx = cleanInner.findIndex(ln => /\bsurf\.ring\b|\bripple\b|\bshock/i.test(ln));
    if (ringLineIdx > 3 && ringLineIdx < cleanInner.length - 1) {
      rawSections = [
        {
          role: "primary_body",
          name: `${baseName} · 主体部分`,
          zOrder: 30,
          setupLines: [],
          bodyLines: cleanInner.slice(0, ringLineIdx),
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64 }
        },
        {
          role: "ground_ripple",
          name: `${baseName} · 波纹与余波`,
          zOrder: 10,
          setupLines: cleanInner.slice(0, Math.min(4, ringLineIdx)),
          bodyLines: cleanInner.slice(ringLineIdx),
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64 }
        }
      ];
    } else {
      rawSections = [
        {
          role: "phase_strike",
          name: `${baseName} · 爆发前半段`,
          zOrder: 30,
          setupLines: [],
          bodyLines: [`if (t <= 0.62) {`, ...cleanInner, `}`],
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64 }
        },
        {
          role: "phase_aftermath",
          name: `${baseName} · 余波消散段`,
          zOrder: 40,
          setupLines: [],
          bodyLines: [`if (t >= 0.32) {`, ...cleanInner, `}`],
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, pivotX: 64, pivotY: 64 }
        }
      ];
    }
  }

  const headerStr = headerLines
    .map(ln => (ln.includes("export default") ? "" : ln))
    .join("\n")
    .trim();

  const importsOnly = headerLines
    .filter(ln => /^\s*(import\b|const\b|let\b|function\b)/.test(ln))
    .join("\n");

  const safePrelude = headerStr && !headerStr.includes("draw(") ? headerStr : importsOnly;

  const groupId = `grp_${baseId}_${Date.now().toString(36)}`;
  const parts = rawSections.slice(0, 4).map((sec, idx) => {
    const partId = `${sanitizePartRole(baseId, idx)}_${sec.role}_${Date.now().toString(36).slice(-4)}`;
    const moduleCode = [
      safePrelude || `import { clamp, lerp, smoothstep } from "/sdk/core/math.js";`,
      ``,
      `export default {`,
      `  id: ${JSON.stringify(partId)},`,
      `  type: "body",`,
      `  archetype: "detached",`,
      `  name: ${JSON.stringify(sec.name)},`,
      `  description: ${JSON.stringify(`拆分自 ${baseName} (${sec.role})`)},`,
      `  durationSec: ${durationSec},`,
      `  defaultPalette: ${JSON.stringify(defaultPalette)},`,
      `  audio: { material: "impact" },`,
      `  draw(surf, t) {`,
      `    const CX = surf.w * 0.5, CY = surf.h * 0.5;`,
      ...sec.setupLines.map(l => `    ${l}`),
      ...sec.bodyLines.map(l => `    ${l}`),
      `    surf.addDarkRim(2);`,
      `    return { impact: t > 0.2 && t < 0.45 ? 0.8 : 0.2, energy: 1 - Math.abs(t - 0.35), headX: CX, headY: CY };`,
      `  }`,
      `};`,
      ``
    ].join("\n");

    return {
      id: partId,
      role: sec.role,
      name: sec.name,
      zOrder: sec.zOrder ?? 30,
      groupId,
      transform: sec.transform,
      code: moduleCode
    };
  });

  void tailLines;
  return { groupId, parts };
}
