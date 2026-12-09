/**
 * `patch-gg/pixelfx` & External Open-Source Skill API-Firewall Adapter.
 * Distills foreign Canvas/GLSL/DOM VFX skills or pasted source snippets into:
 *   1. An API-clean `design-cot.md` pattern & timing guide
 *   2. Firewalled `@sdk`-compatible `src/reference.js` with explicit mapping annotations
 *   3. Normalized `.vfxcard` saved to the local card ecosystem
 */
import fs from "node:fs";
import path from "node:path";

const FIREWALL_RULES = [
  {
    pattern: /\b(fillRect|strokeRect|arc\s*\(|beginPath\s*\(|ctx\.[a-zA-Z0-9_]+|getContext\s*\()\b/g,
    desc: "HTML5 Canvas2D draw calls -> map to IndexSurface primitives (surf.disc / surf.ring / surf.poly / surf.line)"
  },
  {
    pattern: /\b(createImageData|putImageData|ImageData|Uint8ClampedArray)\b/g,
    desc: "Direct RGBA pixel buffer -> map to indexed level 1..6 + surf.put(x, y, lv, vx, vy)"
  },
  {
    pattern: /\b(requestAnimationFrame|cancelAnimationFrame|performance\.now|document\.[a-zA-Z0-9_]+|window\.[a-zA-Z0-9_]+)\b/g,
    desc: "DOM animation loop -> map to stateless normalized `draw(surf, t)` driven by playback progress `t in [0, 1]`"
  },
  {
    pattern: /\b(THREE\.[a-zA-Z0-9_]+|PIXI\.[a-zA-Z0-9_]+|gl_FragColor)\b/g,
    desc: "External renderer object -> map to procedural 2D SDF / particle sampling inside `draw(surf, t)`"
  }
];

function detectMotionPatterns(sourceText) {
  const hints = [];
  if (/Math\.(sin|cos)|atan2/i.test(sourceText)) {
    hints.push("三角极坐标旋涡 / 环形辐射运动（极坐标 `(r, theta)` 映射到 `CX + cos*rx, CY + sin*ry`）");
  }
  if (/noise|fbm|perlin|simplex/i.test(sourceText)) {
    hints.push("连续分形噪声扰动（直接调用 `@sdk/core/math.js` 的 `fbm2` 或 `mulberry32` 进行可复现像素侵蚀）");
  }
  if (/ease|smoothstep|pow|exp/i.test(sourceText)) {
    hints.push("非线性爆发包络（前 20% `outExpo` 极速膨胀，后 60% `smoothstep` 离散褪色）");
  }
  if (/particle|ember|spark|trail|velocity|vx|vy/i.test(sourceText)) {
    hints.push("带速度向量 `(vx, vy)` 的粒子/拖尾轨迹（写像素时传入 `vx, vy` 自动配合引擎 `smear`/`afterimage`）");
  }
  if (!hints.length) {
    hints.push("核心高对比亮核 `lv=6` -> 渐变中调 `lv=4..3` -> 收尾调用 `surf.addDarkRim(1)` 锁定硬核像素暗边");
  }
  return hints;
}

/**
 * Analyze raw source/Markdown or local folder from `patch-gg/pixelfx` style skill
 * and emit an API-firewalled card payload + save via cardStore when provided.
 */
export function adaptPixelfxSkill({
  name = "",
  triggers = [],
  code = "",
  markdown = "",
  phase = "",
  paletteId = "",
  inputDir = "",
  sourceUrl = "https://github.com/patch-gg/pixelfx",
  cardStore = null
} = {}) {
  let collectedCode = String(code || "").trim();
  let collectedMd = String(markdown || "").trim();

  if (inputDir && fs.existsSync(inputDir)) {
    const stat = fs.statSync(inputDir);
    const files = stat.isDirectory()
      ? fs.readdirSync(inputDir, { withFileTypes: true }).filter(d => d.isFile()).map(d => path.join(inputDir, d.name))
      : [inputDir];
    for (const f of files.slice(0, 8)) {
      const ext = path.extname(f).toLowerCase();
      const text = fs.readFileSync(f, "utf8");
      if (ext === ".md" || ext === ".txt") {
        collectedMd += `\n\n## ${path.basename(f)}\n${text.slice(0, 6000)}`;
      } else if (ext === ".js" || ext === ".mjs" || ext === ".ts" || ext === ".glsl") {
        collectedCode += `\n\n// --- Source: ${path.basename(f)} ---\n${text.slice(0, 8000)}`;
      }
    }
  }

  const combined = `${collectedMd}\n${collectedCode}`.trim();
  if (!combined) {
    throw Object.assign(new Error("请提供 `pixelfx` 代码片段、SKILL Markdown 或本地路径"), { status: 400 });
  }

  // Run API Firewall inspection
  const firewallMappings = [];
  let sanitizedSnippet = collectedCode;
  for (const rule of FIREWALL_RULES) {
    const matches = combined.match(rule.pattern);
    if (matches?.length) {
      const uniq = [...new Set(matches)].slice(0, 4).join(", ");
      firewallMappings.push(`- 拦截外部 API (${uniq}): ${rule.desc}`);
    }
    if (sanitizedSnippet) {
      sanitizedSnippet = sanitizedSnippet.replace(rule.pattern, token => `/* [FIREWALL:${token}] */`);
    }
  }

  const motionHints = detectMotionPatterns(combined);
  const derivedName = String(name || collectedMd.match(/^#\s+(.+)$/m)?.[1] || "PixelFX 开源适配卡").trim();
  const trigList = Array.isArray(triggers) && triggers.length
    ? triggers
    : [derivedName.replace(/\s+/g, "").slice(0, 12), "pixelfx"];

  const designCot = [
    `# ${derivedName} (PixelFX API-Firewall Distilled CoT)`,
    "",
    `- 来源说明: ${sourceUrl}`,
    "- 适配原则: 严禁照搬外部 Canvas2D / DOM / rgba API，必须严格转译到 `Anormal IndexSurface (lv 1..6)`。",
    "",
    "## 提取的动态与算法范式",
    ...motionHints.map(h => `- ${h}`),
    "",
    "## API 防火墙映射表",
    ...(firewallMappings.length ? firewallMappings : ["- 未检测到危险 DOM/Canvas 调用，已规范化为 `draw(surf, t)` 接口。"]),
    "",
    ...(collectedMd ? ["## 原始风格要点摘录", collectedMd.slice(0, 1400)] : [])
  ].join("\n");

  const refJs = [
    `/**`,
    ` * Firewalled Reference Template distilled from ${sourceUrl}`,
    ` * Safe zero-dependency @sdk pattern for context distillation.`,
    ` */`,
    `import { clamp, easeOutCubic, fbm2, lerp, mulberry32, smoothstep } from "../../core/math.js";`,
    ``,
    `export const pixelfxAdaptedReference = {`,
    `  id: "card_pixelfx_ref",`,
    `  type: "body",`,
    `  name: ${JSON.stringify(derivedName)},`,
    `  durationSec: 0.9,`,
    `  draw(surf, t) {`,
    `    const CX = surf.w * 0.5, CY = surf.h * 0.5;`,
    `    const u = easeOutCubic(clamp(t));`,
    `    const fade = 1 - smoothstep(clamp((t - 0.45) / 0.55));`,
    `    const rng = mulberry32(77);`,
    `    const count = 20;`,
    `    for (let i = 0; i < count; i++) {`,
    `      const a = (i / count) * Math.PI * 2 + u * 1.4;`,
    `      const rad = lerp(4, 38, u) * (0.85 + rng() * 0.3);`,
    `      const px = CX + Math.cos(a) * rad;`,
    `      const py = CY + Math.sin(a) * rad * 0.85;`,
    `      const lv = fbm2(px * 0.1, py * 0.1 + t * 3) > 0.15 ? 6 : 4;`,
    `      surf.disc(px, py, Math.max(0.8, 2.2 * fade), lv, Math.cos(a), Math.sin(a));`,
    `    }`,
    `    surf.addDarkRim(1);`,
    `    return { impact: t < 0.25 ? 0.9 : 0.2, energy: fade, headX: CX, headY: CY };`,
    `  }`,
    `};`,
    sanitizedSnippet
      ? `\n/* === Firewalled Upstream Reference Excerpt ===\n${sanitizedSnippet.slice(0, 2200).replace(/\*\//g, "* /")}\n*/\n`
      : ""
  ].join("\n");

  const payload = {
    id: `pfx_${Date.now().toString(36)}`,
    name: derivedName,
    triggers: trigList,
    phase: phase || undefined,
    paletteId: paletteId || undefined,
    tags: ["pixelfx", "开源适配", "firewall"],
    summary: `API-Firewall 蒸馏适配自 ${sourceUrl}；保留核心运动/噪波物理，隔离外部渲染 API。`,
    sourceType: "pixelfx",
    author: "PixelFX Skill Adapter",
    designCot,
    srcFiles: { "reference.js": refJs }
  };

  return cardStore ? cardStore.saveCard(payload) : payload;
}
