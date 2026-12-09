/**
 * Lightweight Context Compiler (Priompt Priority Tree + Ax/DSPy L0/L1/L2 Distillation + KV-Cache Static Prefix
 * + Composite Spatiotemporal Contract Injector).
 * Guarantees fixed prefix alignment for prompt caching, resolves `@card` mentions cleanly,
 * enforces ALLOWED_IMPORTS alignment, and binds concurrent sub-parts to a shared spatiotemporal contract.
 */
import { defaultCardStore, inferCardPhase, PHASE_LABELS_ZH, THEME_LABELS_ZH } from "./card-store.mjs";

export const DEFAULT_TOKEN_BUDGET = 4200;

/**
 * Resolve continuous 0..100 `referenceFidelity` slider into 4 synchronized generation dimensions:
 * 1. LLM sampling temperature (`0.85` at 0% creative -> `0.15` at 100% strict fidelity)
 * 2. Stage 1 spatiotemporal topology lock strength
 * 3. Stage 2 reference source injection depth (`L1` inspiration vs full `L2` clone) + helper gate retries
 * 4. Implicit auto-card matching aggressiveness when user omits explicit `@mentions`
 */
export function resolveFidelityProfile(rawFidelity = 70) {
  const num = Number(rawFidelity);
  const value = Math.max(0, Math.min(100, Math.round(Number.isFinite(num) ? num : 70)));
  const tier = value >= 75 ? "strict" : value <= 34 ? "creative" : "balanced";
  const labelZh = tier === "strict" ? "严格复刻" : tier === "creative" ? "自由原创" : "均衡贴合";
  return {
    value,
    tier,
    labelZh,
    temperature: Number((0.85 - (value / 100) * 0.7).toFixed(2)),
    stage1Temp: Number((0.65 - (value / 100) * 0.5).toFixed(2)),
    explicitCardLevel: tier === "creative" ? "L1" : "L2",
    maxSrcChars: tier === "strict" ? 10000 : 8000,
    autoMatchLimit: tier === "creative" ? 0 : 2,
    autoMatchLevel: tier === "strict" ? "L2" : "L1",
    lockTopology: tier === "strict",
    enforceHelperGate: tier === "strict" ? 2 : tier === "balanced" ? 1 : 0
  };
}

export function estimateTokens(text) {
  if (!text) return 0;
  const s = String(text);
  let cjk = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) >= 0x4e00) cjk++;
  }
  const asciiLen = s.length - cjk;
  return Math.ceil(cjk * 1.15 + asciiLen * 0.28);
}

/**
 * Immutable KV-Cache friendly static SDK prefix (kept identical across turns & parallel part requests).
 * Strictly aligned with generator.mjs ALLOWED_IMPORTS & sandbox rules (zero contradictions).
 */
export function buildStaticSdkPrefix(targetKind = "body") {
  return [
    "你是 Anormal VFX Studio 的像素特效工程引擎，专精零外部依赖纯 ES Module 程序化白模与物理材质动画。",
    "",
    "## 引擎契约 (Immutable KV-Cache Prefix)",
    "1. 只输出纯 ES Module (`export default { ... }`)，严禁 DOM / Canvas2D / WebGL / npm 包 / Math.random()。",
    "2. 允许从 `/sdk/core/math.js`、`/sdk/core/bezier.js`、`/sdk/core/timeline.js`、`/sdk/core/pixelfx-kit.js` 导入工具函数与高阶像素原语。",
    "3. 画布固定为 `128x128` 索引表面 (`IndexSurface`)，像素等级严格为 `1..6`（禁止硬编码 RGB）：1=暗轮廓/黑核 2..4=体块体积 5..6=高光热核。",
    "4. 绘元：`surf.put` / `surf.putOverwrite` / `surf.dot`(Bayer 4x4 抖动) / `surf.softDisc`(色板驱动半透明烟雾薄雾) / `surf.disk` / `surf.line` / `surf.poly` / `surf.quadRibbon` / `surf.ring` / `surf.glint` / `surf.addLight`，可配合 `pixelfx-kit.js` 的 `drawCrescentSmear`/`generateBolt`/`drawBolt`/`drawCrystalSpike`/`drawTiltedBand`/`drawSparkle`/`drawFlare8`/`drawPixelSword`/`SimParticles`/`SimBits`/`stepDeterministic`，结尾调用 `surf.addDarkRim(2)`。",
    targetKind === "body"
      ? "5. `body` 默认导出 `{ id, type: 'body', name, description, durationSec, defaultPalette, audio: { material }, draw(surf, t) }` 并返回 `{ impact, energy, headX, headY }`。"
      : `5. 目标资产类型：${targetKind}。`
  ].join("\n");
}

/**
 * Lightweight, zero-contradiction system prefix dedicated to Stage 1 JSON spatiotemporal contract planning.
 * Never instructs the model to output JS ES Modules (eliminates JS-vs-JSON conflict & reduces TTFT).
 */
export function buildContractPlannerSystemPrefix(stageSize = null) {
  const sw = Math.max(32, Math.min(512, Math.round(Number(stageSize?.width) || 128)));
  const sh = Math.max(32, Math.min(512, Math.round(Number(stageSize?.height) || 128)));
  const coordSpace = sw === 128 && sh === 128 ? "stage_128" : `stage_${sw}x${sh}`;
  const aspectHint = sh >= sw * 1.4
    ? `4. 当前为竖长矩形画布 (${sw}×${sh})：请充分利用纵向跨度（例如天顶 y≈${Math.round(sh * 0.08)} 至地面 y≈${Math.round(sh * 0.85)}），不要把所有图形压缩在中间 128px 内。`
    : sw >= sh * 1.4
      ? `4. 当前为宽横矩形画布 (${sw}×${sh})：请充分利用横向跨度（例如左侧 x≈${Math.round(sw * 0.1)} 至右侧 x≈${Math.round(sw * 0.9)}），不要局限于中间 128px。`
      : "";
  return [
    "你是 Anormal VFX Studio 的像素复合特效导演与时空契约规划器。",
    `你的唯一任务：在共享 ${sw}x${sh} 舞台坐标系 (\`coordSpace="${coordSpace}"\`) 内，为复合特效输出严格合法的 \`vfx-composite-contract/1\` JSON 契约。`,
    "规则：",
    "1. 严禁输出任何 JavaScript 代码、注释或多余解说；除可选 `<thinking>...</thinking>` 外只输出一个完整 JSON 对象。",
    `2. 将特效拆分为 2-4 个职责清晰、前后遮挡有序 (\`zOrder\` 由底到顶) 的独立部件，全部直接使用 ${sw}x${sh} 绝对坐标对齐锚点 (\`origin\` / \`impactPoint\` / \`groundY\`)。`,
    "3. 合理规划起势 (`anticipationFrame`) -> 命中爆发 (`impactFrame`) -> 消散 (`dissipateFrame`) 三拍时间窗，且仅 1 个核心部件标记 `isPrimaryAudio: true`。",
    aspectHint
  ].filter(Boolean).join("\n");
}

/**
 * Format explicit `<composite_contract>` block tying a sub-part (or surgically edited child)
 * to its parent composite's shared timeline, beats, spatial anchors, localBox, and zOrder.
 */
export function formatCompositeContractForPart(contract, targetPart = null) {
  if (!contract || typeof contract !== "object") return "";
  const sw = Math.max(32, Math.min(512, Math.round(Number(contract.stage?.width) || 128)));
  const sh = Math.max(32, Math.min(512, Math.round(Number(contract.stage?.height) || 128)));
  const cxDef = Math.round(sw * 0.5);
  const cyDef = Math.round(sh * 0.5);
  const anchors = contract.anchors || { origin: [cxDef, Math.round(sh * 0.14)], impactPoint: [cxDef, Math.round(sh * 0.72)], groundY: Math.round(sh * 0.76), axisDeg: 90, directionVec: [0, 1] };
  const beats = contract.beats || { anticipationFrame: 2, impactFrame: 8, dissipateFrame: 22 };
  const parts = Array.isArray(contract.parts) ? contract.parts : [];
  const activePart = targetPart || (parts.length === 1 ? parts[0] : null);
  const dirVec = Array.isArray(anchors.directionVec) ? anchors.directionVec : [0, 1];
  const coordSpace = contract.coordSpace || (sw === 128 && sh === 128 ? "stage_128" : `stage_${sw}x${sh}`);
  const non128Note = sw !== 128 || sh !== 128
    ? `【自定义画布尺寸 ${sw}×${sh}】：\`surf.w=${sw}, surf.h=${sh}\`，请务必在默认导出对象中声明 \`stageWidth: ${sw}, stageHeight: ${sh}\`；若参考卡源码基于 128x128 编写，复用其绘制原语时必须把坐标与跨度映射到本契约指定的 ${sw}×${sh} 绝对位置！`
    : "";

  const lines = [
    `<composite_contract format="${contract.format || "vfx-composite-contract/1"}" coordSpace="${coordSpace}" stage="${sw}x${sh}">`,
    `总复合特效：${contract.name || "复合主体"} | 画布尺寸=${sw}×${sh} | 总帧数=${contract.totalFrames || 24} @ ${contract.fps || 24}fps`,
    `全局节拍帧：蓄力=f${beats.anticipationFrame}, 命中爆发=f${beats.impactFrame}, 消散=f${beats.dissipateFrame}`,
    `全局共享 ${sw}x${sh} 舞台坐标锚点：origin=[${anchors.origin.join(",")}], impactPoint=[${anchors.impactPoint.join(",")}], groundY=${anchors.groundY}, 主轴方向 axisDeg=${anchors.axisDeg}° (directionVec=[${dirVec.join(",")}])`,
    `【硬性空间原则】：全组所有子部件共享同一张 ${sw}x${sh} 绝对舞台坐标系，外层复合节点 transform 严格恒等 (x=0, y=0, scaleX=1, scaleY=1, rotationDeg=0)！严禁把图形画在 (${cxDef},${cyDef}) 等待外层偏移，必须直接在契约指定的绝对像素坐标内绘制！`,
    non128Note
  ];

  if (activePart) {
    const sp = activePart.spatial || {
      mode: "point",
      center: [64, 64],
      bounds: [18, 18, 110, 110],
      aspectRatio: 1,
      facingDeg: anchors.axisDeg || 0
    };
    const [bMinX, bMinY, bMaxX, bMaxY] = sp.bounds || [18, 18, 110, 110];
    const [cx, cy] = sp.center || [64, 64];
    const modeDetail = sp.mode === "span" && sp.from && sp.to
      ? `跨区间部件 (span)：必须从起点 [${sp.from.join(",")}] 连续延伸至终点 [${sp.to.join(",")}]，质心约在 [${cx},${cy}]，主朝向 ${sp.facingDeg ?? 0}°`
      : sp.mode === "plane"
        ? `透视平面部件 (plane)：必须直接以绝对坐标 (${cx}, ${cy}) 为中心，在代码内部直接按纵横比 ry = rx * ${sp.aspectRatio ?? 0.42} 绘制椭圆/环带（严禁画正圆等外层压扁！）`
        : `局部定点部件 (point)：必须直接以绝对坐标 (${cx}, ${cy}) 为核心中心绘制，主朝向 ${sp.facingDeg ?? 0}°${sp.aspectRatio && sp.aspectRatio !== 1 ? `，椭圆高宽比 ry/rx ≈ ${sp.aspectRatio}` : ""}`;

    lines.push(
      `当前负责子部件：[${activePart.name}] (role=${activePart.role}, zOrder=${activePart.zOrder}, zone=${activePart.zone})`,
      `- 时间契约：活跃帧窗 f${activePart.frameStart}..f${activePart.frameEnd}，峰值爆发帧 f${activePart.peakFrame} (局部归一化进度 peakU=${activePart.peakU})；模块 durationSec 请严格设为 ${activePart.durationSec}，确保在 t ≈ ${(activePart.durationSec * activePart.peakU).toFixed(2)}s 处输出最饱满高光剪影与 impact >= 0.85！`,
      `- 空间契约（沙箱实测硬验收）：${modeDetail}；主要像素必须落在绝对舞台包围盒 x∈[${bMinX}..${bMaxX}], y∈[${bMinY}..${bMaxY}] 内。`,
      sp.contactNote ? `- 部件接壤约束：${sp.contactNote}` : "",
      `- 职责边界：${activePart.description}（严禁重复绘制其他兄弟部件的内容）`
    );
  }

  if (parts.length > 1) {
    const siblingSummary = parts
      .map(p => {
        const sp = p.spatial;
        const loc = sp?.mode === "span" && sp.from && sp.to
          ? `[${sp.from.join(",")}]->[${sp.to.join(",")}]`
          : sp?.center
            ? `[${sp.center.join(",")}]`
            : `@${p.anchorRef}`;
        return `${activePart && p.role === activePart.role ? "[本部件]" : ""}[Z=${p.zOrder}] ${p.name}(${p.role}): f${p.frameStart}-f${p.frameEnd} 峰f${p.peakFrame} 位置${loc}`;
      })
      .join(" | ");
    lines.push(`同组兄弟部件秩序与绝对位置（从底到顶）：${siblingSummary}`);
  }

  lines.push(`</composite_contract>`);
  return lines.filter(Boolean).join("\n");
}

export function extractMentions(prompt) {
  if (!prompt) return [];
  const matches = [...String(prompt).matchAll(/@([a-zA-Z0-9_\u4e00-\u9fa5-]{1,24})/g)];
  return [...new Set(matches.map(m => m[1].trim()).filter(Boolean))];
}

function resolveCardsForPrompt(prompt, cardStore, explicitCardIds = []) {
  const catalog = cardStore.listCards();
  const explicitMentionTokens = extractMentions(prompt).map(x => x.toLowerCase());
  const explicitIdsLower = new Set((explicitCardIds || []).map(x => String(x).toLowerCase()));
  const promptLower = String(prompt || "").toLowerCase();

  const mentionedIds = new Set();
  const mentioned = [];
  const addMentioned = (card) => {
    if (!card || mentionedIds.has(card.id)) return;
    mentionedIds.add(card.id);
    mentioned.push({ card, score: 100 });
  };

  // 1. Explicit card IDs passed programmatically
  for (const c of catalog) {
    if (explicitIdsLower.has(c.id.toLowerCase())) addMentioned(c);
  }

  // 2. Exact-first resolution per @mention token so short triggers like @剑 don't hijack unrelated cards (e.g. @大剑重劈)
  for (const m of explicitMentionTokens) {
    const exactMatches = catalog.filter(c => {
      const idLower = c.id.toLowerCase();
      const trigLower = (c.triggers || []).map(t => String(t).toLowerCase());
      return idLower === m || trigLower.includes(m);
    });
    if (exactMatches.length > 0) {
      for (const c of exactMatches) addMentioned(c);
      continue;
    }
    const fuzzyMatches = catalog
      .map(c => {
        const trigLower = (c.triggers || []).map(t => String(t).toLowerCase());
        const hit = trigLower.find(tr => tr.includes(m) || m.includes(tr));
        if (!hit && !String(c.name || "").toLowerCase().includes(m)) return null;
        const lenDiff = hit ? Math.abs(hit.length - m.length) : 20;
        return { card: c, penalty: lenDiff };
      })
      .filter(Boolean)
      .sort((a, b) => a.penalty - b.penalty);
    if (fuzzyMatches.length > 0) {
      addMentioned(fuzzyMatches[0].card);
    }
  }

  const autoMatched = [];
  for (const c of catalog) {
    if (mentionedIds.has(c.id)) continue;
    const trigLower = (c.triggers || []).map(t => String(t).toLowerCase());
    let kwScore = 0;
    for (const tr of trigLower) {
      if (tr && promptLower.includes(tr)) kwScore += 20;
    }
    for (const tag of (c.tags || [])) {
      if (tag && promptLower.includes(String(tag).toLowerCase())) kwScore += 10;
    }
    if (kwScore > 0) {
      autoMatched.push({ card: c, score: kwScore });
    }
  }

  autoMatched.sort((a, b) => b.score - a.score);
  return {
    mentioned: mentioned.map(x => x.card),
    autoMatched: autoMatched.slice(0, 2).map(x => x.card)
  };
}

const PHASE_TIMING_HINTS = {
  anticipation: "适用于起势/蓄力预警段（压低前期亮度并聚拢势能，在爆发前收敛出清晰前摇）",
  process: "适用于过程/主轴释放段（强对比剪影、高速抹影与 L6 热锋，承担核心打击表现）",
  dissipation: "适用于消散/冲击余韵段（爆裂释压、FBM 负空间蚀刻与碎屑冷却，干净收尾归零）",
  composite: "完整三段式（起势 -> 过程 -> 消散）全生命周期参考范式"
};

/**
 * Extract named procedural geometry helper functions from a reference card's `srcFiles`
 * (e.g., `drawPixelSword`, `drawPixelFist`, `drawJaggedBolt`, `drawDiamondRay`, `drawCrescentArc`).
 */
export function extractCardExportedHelpers(srcFiles = {}) {
  const found = new Set();
  for (const code of Object.values(srcFiles || {})) {
    const src = String(code || "");
    for (const m of src.matchAll(/(?:export\s+)?function\s+(draw[A-Z][A-Za-z0-9_]*)\s*\(/g)) {
      found.add(m[1]);
    }
    for (const m of src.matchAll(/export\s*\{\s*([^}]+)\s*\}/g)) {
      for (const tok of m[1].split(",")) {
        const name = tok.trim().split(/\s+as\s+/)[0].trim();
        if (/^draw[A-Z]/.test(name)) found.add(name);
      }
    }
  }
  return [...found];
}

function formatCardAtLevel(fullCard, level = "L1", { maxSrcChars = 8000 } = {}) {
  if (!fullCard) return "";
  const phaseKey = fullCard.phase || inferCardPhase(fullCard);
  const phaseLabel = PHASE_LABELS_ZH[phaseKey] || "过程";
  const phaseBadge = fullCard.subCategory ? `${phaseLabel}·${fullCard.subCategory}` : phaseLabel;
  if (level === "L0") {
    return `- [@${fullCard.triggers?.[0] || fullCard.id}] [${phaseBadge}] ${fullCard.name}: ${fullCard.summary}`;
  }
  const partsNote = fullCard.topology?.parts?.length
    ? `\n拓扑拆件建议: ${fullCard.topology.parts.map(p => `${p.name}(${p.role}, Z${p.zOrder ?? 30}, f${p.frameStart}-${p.frameEnd}${p.peakFrame != null ? `, 峰f${p.peakFrame}` : ""})`).join(" -> ")}`
    : "";
  const l1 = [
    `### 参考卡 [@${fullCard.triggers?.[0] || fullCard.id}] ${fullCard.name} (cardId="${fullCard.id}" | ${phaseBadge} | ${fullCard.sourceType})`,
    `生命周期定位: ${PHASE_TIMING_HINTS[phaseKey] || PHASE_TIMING_HINTS.process}`,
    (fullCard.designCot || fullCard.summary || "").trim(),
    partsNote
  ].filter(Boolean).join("\n");

  if (level === "L1") return l1;

  const srcEntries = Object.entries(fullCard.srcFiles || {});
  const srcBlock = srcEntries.length
    ? srcEntries
        .slice(0, 2)
        .map(([fname, code]) => `\`\`\`js\n// ${fname}\n${String(code).trim().slice(0, maxSrcChars)}\n\`\`\``)
        .join("\n")
    : "";
  return [l1, srcBlock].filter(Boolean).join("\n\n");
}

function buildBoundCardInheritanceBlock(fullCard, blueprintPart = null, { maxSrcChars = 9000, fidelityProfile = null } = {}) {
  if (!fullCard) return "";
  const profile = fidelityProfile || resolveFidelityProfile(70);
  const phaseKey = fullCard.phase || inferCardPhase(fullCard);
  const phaseLabel = PHASE_LABELS_ZH[phaseKey] || "过程";
  const themeLabel = fullCard.themeCategory ? THEME_LABELS_ZH[fullCard.themeCategory] || "" : "";
  const helpers = extractCardExportedHelpers(fullCard.srcFiles);
  const partRole = blueprintPart?.role || "";
  const partName = blueprintPart?.name || "";

  if (profile.tier === "creative") {
    const l1Block = formatCardAtLevel(fullCard, "L1");
    return [
      `<reference_card_inspiration cardId="${fullCard.id}" name="${fullCard.name}" phase="${phaseLabel}" fidelity="${profile.value}% (${profile.labelZh})">`,
      `【自由创造模式（参考相关性 ${profile.value}%）】：`,
      `1. 参考卡「${fullCard.name}」仅作为气质、节奏与像素工艺的灵感来源，严禁机械照搬其结构。`,
      `2. 鼓励大胆原创全新的几何剪影、复合层次、动态曲线与粒子编排，同时保持高对比像素审美（暗轮廓 lv=1、清晰热核 lv=6、善用 pixelfx-kit.js 绘元）。`,
      "",
      l1Block,
      `</reference_card_inspiration>`
    ].join("\n");
  }

  const srcBlock = formatCardAtLevel(fullCard, "L2", { maxSrcChars: Math.max(maxSrcChars, profile.maxSrcChars) });
  const isStrict = profile.tier === "strict";

  return [
    `<reference_card_inheritance cardId="${fullCard.id}" name="${fullCard.name}" phase="${phaseLabel}"${themeLabel ? ` theme="${themeLabel}"` : ""} fidelity="${profile.value}% (${profile.labelZh})">`,
    isStrict
      ? `【严格高保真复刻指令（参考相关性 ${profile.value}% · 最高优先级）】：`
      : `【核心基座强继承指令（参考相关性 ${profile.value}% · 均衡贴合）】：`,
    `1. 当前子部件 [${partName || fullCard.name}] (role=${partRole || "core"}) 显式绑定参考卡「${fullCard.name}」。`,
    helpers.length
      ? `2. 必须直接移植/导入并调用参考卡的核心绘制原语：\`${helpers.join("`, `")}\`（保留其精确朝向、比例、斜切面分级与粒子构造，严禁另起炉灶退化为简陋形状！）。`
      : `2. ${isStrict ? "必须逐项高保真复刻" : "必须直接继承"}参考卡源码中的核心轮廓几何、\`pixelfx-kit.js\` 绘元/物理粒子配方、压扁透视比、暗核与热锋（lv=1..6）对比层次及消散算法。`,
    isStrict
      ? `3. 严格贴合参考卡的动态曲线、粒子数量密度、节拍比例与画面构图，仅针对用户提示词明确要求修改的元素/方向/尺度做精准适配，禁止擅自删除参考卡标志性视觉细节！`
      : (partRole
          ? `3. 重点提取源码中与 \`role:${partRole}\` 对应的逻辑段落进行增强，按用户提示主题与契约时空坐标做高工艺像素变体升级，严禁重复绘制其他兄弟部件的内容。`
          : `3. 以参考卡完整源码为几何与节奏基座，按用户提示主题做高工艺像素变体升级。`),
    `4. 坐标系安全自检：屏幕 Y 轴向下增大（顶部 Y 小、底部 Y 大），绘制垂直向下的剑/光柱/雷柱时，剑柄/起点在上方（y 小），剑尖/落点在下方（y 大），严禁坐标正负号写反！`,
    "",
    srcBlock,
    `</reference_card_inheritance>`
  ].join("\n");
}

/**
 * Compile optimized prompt context respecting strict token budget via Priompt priorities
 * and L2 -> L1 -> L0 progressive distillation.
 * When `boundCardId` is provided (Stage 2 per-part targeted binding), injects ONLY that card's
 * full untruncated source inside `<reference_card_inheritance>` with elevated budget (zero cross-card drift).
 */
export function compileGenerationContext({
  prompt = "",
  targetKind = "body",
  budget = DEFAULT_TOKEN_BUDGET,
  maxCardLevel = "L2",
  boundCardId = null,
  explicitCardIds = [],
  referenceFidelity = 70,
  stageSize = null,
  contract = null,
  parentContract = null,
  blueprintPart = null,
  editAsset = null,
  cardStore = defaultCardStore,
  extraSnippets = []
} = {}) {
  const fidelityProfile = resolveFidelityProfile(referenceFidelity);
  const staticSystemPrefix = buildStaticSdkPrefix(targetKind);
  const prefixTokens = estimateTokens(staticSystemPrefix);

  const activeContract = contract || parentContract || null;
  let contractTargetPart = blueprintPart;
  if (!contractTargetPart && activeContract && editAsset?.role) {
    contractTargetPart = (activeContract.parts || []).find(p => p.role === editAsset.role) || null;
  }
  const contractBlock = activeContract ? formatCompositeContractForPart(activeContract, contractTargetPart) : "";
  const sw = Math.max(32, Math.min(512, Math.round(Number(stageSize?.width || activeContract?.stage?.width) || 128)));
  const sh = Math.max(32, Math.min(512, Math.round(Number(stageSize?.height || activeContract?.stage?.height) || 128)));
  const stageHeader = sw !== 128 || sh !== 128
    ? `目标逻辑画布尺寸：${sw}×${sh}（surf.w=${sw}, surf.h=${sh}；请充分利用完整画布空间绘制，并在 export default 中导出 stageWidth: ${sw}, stageHeight: ${sh}）`
    : "";

  const taskHeader = [
    `用户目标：${prompt}`,
    `参考贴合策略：相关性 ${fidelityProfile.value}%（${fidelityProfile.labelZh}）`,
    stageHeader,
    contractBlock,
    !contractBlock && blueprintPart
      ? `\n当前负责生成独立子部件 [${blueprintPart.name}] (role=${blueprintPart.role})：\n- 子部件职责：${blueprintPart.description}\n- 时间窗：帧 ${blueprintPart.frameStart}..${blueprintPart.frameEnd}\n- 请围绕 (${Math.round(sw * 0.5)},${Math.round(sh * 0.5)}) 绘制独立部件，严禁杂糅其他部件。`
      : "",
    editAsset
      ? `\n局部编辑模式：仅围绕现有资产 ${editAsset.id} 进行定向强化，保留既有有效结构与时空对齐约定。`
      : ""
  ].filter(Boolean).join("\n\n");

  const taskTokens = estimateTokens(taskHeader);
  const effectiveBudget =
    (boundCardId || fidelityProfile.tier === "strict") && maxCardLevel === "L2"
      ? Math.max(budget, fidelityProfile.tier === "strict" ? 8600 : 7600)
      : budget;
  let remainingBudget = Math.max(400, effectiveBudget - prefixTokens - taskTokens);

  const matchedCards = [];
  const cardBlocks = [];
  let cardTokens = 0;
  let boundCardMeta = null;

  // Per-part targeted binding mode: inject ONLY the bound card respecting fidelityProfile!
  if (boundCardId && maxCardLevel === "L2") {
    const fullBound = cardStore.getCard(boundCardId);
    if (fullBound) {
      const inheritanceBlock = buildBoundCardInheritanceBlock(fullBound, contractTargetPart, {
        maxSrcChars: fidelityProfile.maxSrcChars,
        fidelityProfile
      });
      const bt = estimateTokens(inheritanceBlock);
      cardBlocks.push(inheritanceBlock);
      cardTokens += bt;
      remainingBudget = Math.max(0, remainingBudget - bt);
      const effectiveLvl = fidelityProfile.tier === "creative" ? "L1" : "L2";
      matchedCards.push({ id: fullBound.id, name: fullBound.name, level: effectiveLvl, explicit: true, bound: true });
      boundCardMeta = {
        id: fullBound.id,
        name: fullBound.name,
        phase: fullBound.phase || inferCardPhase(fullBound),
        paletteId: fullBound.paletteId || "",
        helpers: extractCardExportedHelpers(fullBound.srcFiles)
      };
    }
  }

  if (!boundCardMeta) {
    const { mentioned, autoMatched: rawAuto } = resolveCardsForPrompt(prompt, cardStore, explicitCardIds);
    const autoMatched = rawAuto.slice(0, fidelityProfile.autoMatchLimit);
    const allowedExplicitLevels =
      maxCardLevel === "L0" ? ["L0"]
      : (maxCardLevel === "L1" || fidelityProfile.explicitCardLevel === "L1") ? ["L1", "L0"]
      : ["L2", "L1", "L0"];
    const allowedAutoLevels =
      maxCardLevel === "L0" ? ["L0"]
      : (maxCardLevel === "L2" && fidelityProfile.autoMatchLevel === "L2") ? ["L2", "L1", "L0"]
      : ["L1", "L0"];

    // Priority 85: Explicit @mentioned cards
    for (const c of mentioned) {
      const full = cardStore.getCard(c.id) || c;
      let selectedLevel = "L0";
      let text = "";
      for (const lvl of allowedExplicitLevels) {
        const candidate = formatCardAtLevel(full, lvl, { maxSrcChars: fidelityProfile.maxSrcChars });
        const t = estimateTokens(candidate);
        if (t <= remainingBudget || lvl === "L0") {
          text = candidate;
          selectedLevel = lvl;
          remainingBudget = Math.max(0, remainingBudget - t);
          cardTokens += t;
          break;
        }
      }
      cardBlocks.push(text);
      matchedCards.push({ id: full.id, name: full.name, level: selectedLevel, explicit: true });
    }

    // Priority 65: Implicit keyword-matched cards (disabled in creative mode; promoted to L2 in strict mode)
    for (const c of autoMatched) {
      const full = cardStore.getCard(c.id) || c;
      for (const lvl of allowedAutoLevels) {
        const candidate = formatCardAtLevel(full, lvl, { maxSrcChars: fidelityProfile.maxSrcChars });
        const tc = estimateTokens(candidate);
        if (tc <= remainingBudget) {
          remainingBudget -= tc;
          cardTokens += tc;
          cardBlocks.push(candidate);
          matchedCards.push({ id: full.id, name: full.name, level: lvl, explicit: false });
          break;
        }
      }
    }
  }

  // Priority 45: Extra snippets
  const snippetBlocks = [];
  let snippetTokens = 0;
  for (const sn of extraSnippets || []) {
    const sTxt = String(sn || "").trim();
    if (!sTxt) continue;
    const st = estimateTokens(sTxt);
    if (st <= remainingBudget) {
      remainingBudget -= st;
      snippetTokens += st;
      snippetBlocks.push(sTxt);
    }
  }

  const contextPrompt = [
    taskHeader,
    cardBlocks.length ? `\n## 引用参考卡知识蒸馏\n${cardBlocks.join("\n\n")}` : "",
    snippetBlocks.length ? `\n## 局部结构参考\n${snippetBlocks.join("\n")}` : ""
  ].filter(Boolean).join("\n");

  const used = prefixTokens + taskTokens + cardTokens + snippetTokens;

  return {
    staticSystemPrefix,
    contextPrompt,
    cardKnowledgeBlock: cardBlocks.join("\n\n"),
    taskHeader,
    matchedCards,
    boundCardMeta,
    fidelityProfile,
    tokenReport: {
      budget: effectiveBudget,
      used,
      prefixTokens,
      taskTokens,
      cardTokens,
      snippetTokens,
      remaining: Math.max(0, effectiveBudget - used)
    }
  };
}
