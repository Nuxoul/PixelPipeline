/**
 * Local-First `.vfxcard` Reference Card Package Store.
 * Supports built-in archetype cards (`vfx-studio/sdk/cards/*`),
 * user-created cards (`vfx-studio/projects/.cards/*`), canvas selection capture,
 * `.vfxcard` JSON bundle import/export, and AI creator Markdown snippet ingestion.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SDK_CARDS_DIR = path.resolve(__dirname, "../sdk/cards");
const DEFAULT_USER_CARDS_DIR = path.resolve(__dirname, "../projects/.cards");

export const CARD_LIFECYCLE_PHASES = ["anticipation", "process", "dissipation", "composite"];

export const PHASE_LABELS_ZH = {
  anticipation: "起势",
  process: "过程",
  dissipation: "消散",
  composite: "完整复合"
};

export const CARD_THEME_CATEGORIES = [
  "melee",
  "weapon_martial",
  "fire",
  "explosion_impact",
  "lightning",
  "ice",
  "arcane",
  "holy",
  "shadow",
  "water_nature_scifi"
];

export const THEME_LABELS_ZH = {
  melee: "近战斩击",
  weapon_martial: "剑阵拳劲",
  fire: "火焰熔岩",
  explosion_impact: "爆裂冲击",
  lightning: "雷电风暴",
  ice: "寒冰冰霜",
  arcane: "奥术星辰",
  holy: "圣光治愈",
  shadow: "暗影虚空",
  water_nature_scifi: "水自然科幻"
};

export function inferCardThemeCategory(meta = {}) {
  const raw = String(meta.themeCategory || "").trim().toLowerCase();
  if (CARD_THEME_CATEGORIES.includes(raw)) return raw;
  const hay = [
    meta.id,
    meta.name,
    meta.subCategory,
    meta.summary,
    ...(Array.isArray(meta.tags) ? meta.tags : []),
    ...(Array.isArray(meta.triggers) ? meta.triggers : [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/sword|fist|hammer|finale|剑|拳|重锤|绝杀/.test(hay)) return "weapon_martial";
  if (/slash|cleave|claw|thrust|scythe|blade|draw|斩|刀|利爪|突刺|镰|拔刀|月牙/.test(hay)) return "melee";
  if (/fire|flame|meteor|tornado|spirit_flame|火|焰|熔岩|陨石|幽火/.test(hay)) return "fire";
  if (/lightning|thunder|zap|volt|chain_light|ball_light|雷|电|闪电/.test(hay)) return "lightning";
  if (/ice|frost|blizzard|snow|冰|霜|雪|寒/.test(hay)) return "ice";
  if (/holy|smite|heal|feather|halo|blessing|圣|治愈|羽|神圣/.test(hay)) return "holy";
  if (/shadow|void|black_hole|eclipse|dark_exp|tendril|暗影|黑洞|虚空|日蚀|触须/.test(hay)) return "shadow";
  if (/arcane|magic_circle|rune|spell|star_fall|rift|法阵|符文|奥术|星陨|预警|裂隙/.test(hay)) return "arcane";
  if (/water|whirlpool|earth|poison|emp|portal|beam|laser|scifi|水|地刺|毒雾|电磁|传送|光束|科幻/.test(hay)) return "water_nature_scifi";
  return "explosion_impact";
}

/**
 * Normalize or infer a card's VFX lifecycle phase (`anticipation | process | dissipation | composite`)
 * so legacy user cards and imported snippets automatically slot into the lifecycle taxonomy.
 */
export function inferCardPhase(meta = {}) {
  const raw = String(meta.phase || "").trim().toLowerCase();
  if (CARD_LIFECYCLE_PHASES.includes(raw)) return raw;
  const hay = [
    meta.id,
    meta.name,
    meta.category,
    meta.subCategory,
    meta.summary,
    ...(Array.isArray(meta.tags) ? meta.tags : []),
    ...(Array.isArray(meta.triggers) ? meta.triggers : [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/复合|全集|三段|绝杀|composite|finale|full/.test(hay)) return "composite";
  if (/起势|蓄力|聚气|法阵|预警|锁敌|拔刀|寒芒|凝聚|charge|gather|telegraph|rune|circle|windup|anticipation|draw/.test(hay)) {
    return "anticipation";
  }
  if (/消散|冲击波|气浪|波纹|受击|爆裂|灰烬|烟散|烟尘|裂隙|碎晶|余韵|shockwave|ripple|burst|impact|dissolve|ember|ash|shatter|dissipation/.test(hay)) {
    return "dissipation";
  }
  return "process";
}

export function sanitizeCardId(raw) {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!s || s === "." || s === "..") return `card_${Date.now().toString(36)}`;
  return s.slice(0, 64);
}

function isSubPath(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function readSrcFolder(dirPath) {
  const srcDir = path.join(dirPath, "src");
  const out = {};
  if (!fs.existsSync(srcDir)) return out;
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (ent.isFile() && /\.(js|mjs|ts|glsl)$/i.test(ent.name)) {
      out[ent.name] = fs.readFileSync(path.join(srcDir, ent.name), "utf8");
    }
  }
  return out;
}

function loadCardFromDir(cardDir, builtin = false) {
  const manifestPath = path.join(cardDir, "manifest.json");
  const manifest = readJsonSafe(manifestPath);
  if (!manifest || typeof manifest.id !== "string") return null;
  const cotPath = path.join(cardDir, manifest.files?.cot || "design-cot.md");
  const topoPath = path.join(cardDir, manifest.files?.topology || "topology.json");
  const audioPath = path.join(cardDir, "audio-recipe.json");

  const designCot = fs.existsSync(cotPath) ? fs.readFileSync(cotPath, "utf8") : "";
  const topology = readJsonSafe(topoPath, null);
  const audioRecipe = readJsonSafe(audioPath, null);
  const srcFiles = readSrcFolder(cardDir);

  const phase = inferCardPhase({
    phase: manifest.phase,
    id: manifest.id,
    name: manifest.name,
    category: manifest.category,
    subCategory: manifest.subCategory,
    summary: manifest.summary,
    tags: manifest.tags,
    triggers: manifest.triggers
  });

  const themeCategory = inferCardThemeCategory({
    themeCategory: manifest.themeCategory,
    id: manifest.id,
    name: manifest.name,
    subCategory: manifest.subCategory,
    summary: manifest.summary,
    tags: manifest.tags,
    triggers: manifest.triggers
  });

  const l0 = {
    format: manifest.format || "vfx-card/1",
    id: manifest.id,
    name: manifest.name || manifest.id,
    triggers: Array.isArray(manifest.triggers) && manifest.triggers.length ? manifest.triggers : [manifest.id],
    tags: Array.isArray(manifest.tags) ? manifest.tags : [],
    category: manifest.category || "attack",
    phase,
    themeCategory,
    subCategory: manifest.subCategory || "",
    paletteId: manifest.paletteId || "",
    summary: manifest.summary || "",
    sourceType: manifest.sourceType || (builtin ? "native" : "user"),
    author: manifest.author || "Unknown",
    recommendedParts: Array.isArray(manifest.recommendedParts) ? manifest.recommendedParts : [],
    tokenEstimateL1: Number(manifest.tokenEstimateL1 || Math.ceil(designCot.length * 0.45) || 160),
    builtin,
    updatedAt: manifest.updatedAt || null
  };

  return {
    ...l0,
    designCot,
    topology,
    audioRecipe,
    srcFiles
  };
}

export function createCardStore({
  sdkCardsDir = DEFAULT_SDK_CARDS_DIR,
  userCardsDir = DEFAULT_USER_CARDS_DIR
} = {}) {
  function resolveUserCardDir(id) {
    const clean = sanitizeCardId(id);
    const full = path.resolve(userCardsDir, clean);
    if (!isSubPath(userCardsDir, full)) {
      throw new Error("Invalid card path");
    }
    return { cleanId: clean, full };
  }

  function listAllCardsInternal() {
    const map = new Map();
    if (fs.existsSync(sdkCardsDir)) {
      for (const ent of fs.readdirSync(sdkCardsDir, { withFileTypes: true })) {
        if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
        const c = loadCardFromDir(path.join(sdkCardsDir, ent.name), true);
        if (c) map.set(c.id, c);
      }
    }
    if (fs.existsSync(userCardsDir)) {
      for (const ent of fs.readdirSync(userCardsDir, { withFileTypes: true })) {
        if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
        const c = loadCardFromDir(path.join(userCardsDir, ent.name), false);
        // PixelPipeline: one of his under the name of a built-in one is his (its code came from outside and must never be run as ours): overrides says that it hides one
        if (c) map.set(c.id, { ...c, builtin: false, overrides: map.has(c.id) });
      }
    }
    return [...map.values()].sort((a, b) => {
      if (a.builtin !== b.builtin) return a.builtin ? 1 : -1;
      return String(a.name).localeCompare(String(b.name), "zh-CN");
    });
  }

  function listCards() {
    return listAllCardsInternal().map(({ designCot, topology, audioRecipe, srcFiles, ...l0 }) => ({
      ...l0,
      hasTopology: Boolean(topology?.parts?.length),
      srcFileNames: Object.keys(srcFiles || {}),
      hasAudioRecipe: Boolean(audioRecipe)
    }));
  }

  function getCard(id) {
    const all = listAllCardsInternal();
    const q = String(id || "").trim().toLowerCase();
    return all.find(c => c.id.toLowerCase() === q) || null;
  }

  function saveCard(payload) {
    if (!payload || typeof payload !== "object") {
      throw Object.assign(new Error("无效的参考卡数据"), { status: 400 });
    }
    const name = String(payload.name || payload.id || "未命名参考卡").trim();
    const requestedId = payload.id || name.replace(/[\u4e00-\u9fa5]/g, "") || `card_${Date.now().toString(36)}`;
    const { cleanId, full } = resolveUserCardDir(requestedId);

    const triggers = Array.isArray(payload.triggers) && payload.triggers.length
      ? [...new Set(payload.triggers.map(x => String(x).replace(/^@/, "").trim()).filter(Boolean))]
      : [name.slice(0, 12), cleanId];

    const tags = Array.isArray(payload.tags)
      ? [...new Set(payload.tags.map(x => String(x).trim()).filter(Boolean))]
      : [];

    // Support direct canvas node capture into topology + src
    let topology = payload.topology || null;
    if (!topology && Array.isArray(payload.selectionNodes) && payload.selectionNodes.length) {
      topology = {
        groupRole: cleanId,
        parts: payload.selectionNodes.map((n, idx) => ({
          role: n.data?.role || `${n.type}_${idx + 1}`,
          name: n.data?.name || n.type || `部件 ${idx + 1}`,
          frameStart: n.data?.frameStart ?? 0,
          frameEnd: n.data?.frameEnd ?? 20,
          defaultTransform: n.data?.transform || { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 },
          audioMaterial: n.data?.audioRecipe?.material || "impact"
        }))
      };
    }

    const srcFiles = { ...(payload.sourceFiles || {}), ...(payload.srcFiles || {}) }; // PixelPipeline: the page says sourceFiles; without it a saved card lost its code
    if (typeof payload.bodySource === "string" && payload.bodySource.trim()) {
      srcFiles["reference.js"] = payload.bodySource;
    }

    const designCot = String(
      payload.designCot ||
      `# ${name}\n\n- 适用触发词：${triggers.map(t => `@${t}`).join("、")}\n- 摘要：${payload.summary || "用户工作台保存的效果结构参考"}\n`
    ).trim() + "\n";

    fs.mkdirSync(full, { recursive: true });
    fs.writeFileSync(path.join(full, "design-cot.md"), designCot, "utf8");

    if (topology) {
      atomicWriteJson(path.join(full, "topology.json"), topology);
    }
    if (payload.audioRecipe) {
      atomicWriteJson(path.join(full, "audio-recipe.json"), payload.audioRecipe);
    }

    const srcDir = path.join(full, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    const srcRelNames = [];
    for (const [fname, code] of Object.entries(srcFiles)) {
      if (typeof code !== "string") continue;
      const safeName = path.basename(fname).replace(/[^a-zA-Z0-9._-]+/g, "_") || "reference.js";
      fs.writeFileSync(path.join(srcDir, safeName), code, "utf8");
      srcRelNames.push(`src/${safeName}`);
    }

    const recommendedParts = Array.isArray(payload.recommendedParts) && payload.recommendedParts.length
      ? payload.recommendedParts
      : (topology?.parts || []).map(p => ({
          role: p.role,
          name: p.name,
          material: p.audioMaterial || "impact",
          timing: `${p.frameStart ?? 0}-${p.frameEnd ?? 20}`
        }));

    const resolvedPhase = inferCardPhase({
      phase: payload.phase,
      id: cleanId,
      name,
      category: payload.category,
      subCategory: payload.subCategory,
      summary: payload.summary,
      tags,
      triggers
    });

    const resolvedTheme = inferCardThemeCategory({
      themeCategory: payload.themeCategory,
      id: cleanId,
      name,
      subCategory: payload.subCategory,
      summary: payload.summary,
      tags,
      triggers
    });

    const manifest = {
      format: "vfx-card/1",
      id: cleanId,
      name,
      triggers,
      tags,
      category: payload.category || (resolvedPhase === "anticipation" ? "status" : resolvedPhase === "dissipation" ? "impact" : "attack"),
      phase: resolvedPhase,
      themeCategory: resolvedTheme,
      subCategory: String(payload.subCategory || "").trim(),
      paletteId: String(payload.paletteId || "").trim(),
      summary: String(payload.summary || designCot.split("\n").find(l => l && !l.startsWith("#")) || name).slice(0, 140),
      sourceType: payload.sourceType || "user",
      author: payload.author || "Workspace Creator",
      recommendedParts,
      files: {
        cot: "design-cot.md",
        topology: topology ? "topology.json" : undefined,
        src: srcRelNames
      },
      tokenEstimateL1: Math.ceil(designCot.length * 0.45),
      updatedAt: new Date().toISOString()
    };
    atomicWriteJson(path.join(full, "manifest.json"), manifest);
    return getCard(cleanId);
  }

  function deleteCard(id) {
    const clean = sanitizeCardId(id);
    const full = path.resolve(userCardsDir, clean);
    if (!isSubPath(userCardsDir, full)) {
      throw Object.assign(new Error("非法卡片路径"), { status: 403 });
    }
    if (!fs.existsSync(full)) {
      throw Object.assign(new Error("内置母型卡不可删除（仅可删除自定义/导入参考卡）"), { status: 400 });
    }
    fs.rmSync(full, { recursive: true, force: true });
    return { ok: true, deleted: clean };
  }

  function exportCardBundle(id) {
    const card = getCard(id);
    if (!card) throw Object.assign(new Error(`未找到参考卡: ${id}`), { status: 404 });
    return {
      format: "vfx-card-bundle/1",
      manifest: {
        id: card.id,
        name: card.name,
        triggers: card.triggers,
        tags: card.tags,
        category: card.category,
        phase: card.phase || inferCardPhase(card),
        subCategory: card.subCategory || "",
        paletteId: card.paletteId || "",
        summary: card.summary,
        sourceType: card.sourceType,
        author: card.author,
        recommendedParts: card.recommendedParts
      },
      designCot: card.designCot,
      topology: card.topology,
      audioRecipe: card.audioRecipe,
      srcFiles: card.srcFiles
    };
  }

  function importCardFromPackage(input) {
    let rawObj = input;
    if (typeof input === "string") {
      const trimmed = input.trim();
      if (trimmed.startsWith("{")) {
        try {
          rawObj = JSON.parse(trimmed);
        } catch {
          rawObj = { markdown: trimmed };
        }
      } else {
        rawObj = { markdown: trimmed };
      }
    }

    if (rawObj?.bundle && typeof rawObj.bundle === "object") {
      rawObj = rawObj.bundle;
    }

    // 1. Portable .vfxcard JSON bundle
    if (rawObj?.format === "vfx-card-bundle/1" || rawObj?.manifest) {
      const m = rawObj.manifest || rawObj;
      return saveCard({
        id: m.id,
        name: m.name,
        triggers: m.triggers,
        tags: m.tags,
        category: m.category,
        phase: m.phase,
        subCategory: m.subCategory,
        paletteId: m.paletteId,
        summary: m.summary,
        sourceType: m.sourceType || "imported",
        author: m.author || "Shared Creator",
        recommendedParts: m.recommendedParts,
        designCot: rawObj.designCot || m.designCot || "",
        topology: rawObj.topology || null,
        audioRecipe: rawObj.audioRecipe || null,
        srcFiles: rawObj.srcFiles || {}
      });
    }

    // 2. Creator shared Markdown / AI conversation snippet
    const md = String(rawObj?.markdown || rawObj?.text || "").trim();
    if (!md) {
      throw Object.assign(new Error("请提供 `.vfxcard` JSON 或包含思维链/代码的 Markdown 内容"), { status: 400 });
    }

    const headingMatch = md.match(/^#\s+(.+)$/m);
    const derivedName = String(rawObj?.name || headingMatch?.[1] || "创作者导入参考卡").trim();
    const inlineTriggers = [...md.matchAll(/@([a-zA-Z0-9_\u4e00-\u9fa5-]{1,20})/g)].map(m => m[1]);
    const triggers = rawObj?.triggers?.length
      ? rawObj.triggers
      : (inlineTriggers.length ? inlineTriggers : [derivedName.slice(0, 12)]);

    const srcFiles = {};
    let blockIdx = 1;
    const cotOnly = md.replace(/```(?:js|javascript|mjs|glsl)?\n([\s\S]*?)```/gi, (_m, code) => {
      srcFiles[`snippet_${blockIdx++}.js`] = code.trim() + "\n";
      return "";
    }).trim();

    return saveCard({
      id: rawObj?.id || `md_${Date.now().toString(36)}`,
      name: derivedName,
      triggers,
      tags: rawObj?.tags || ["创作者分享", "markdown"],
      summary: rawObj?.summary || derivedName,
      sourceType: rawObj?.sourceType || "markdown",
      author: rawObj?.author || "Community AI Share",
      designCot: cotOnly || `# ${derivedName}\n`,
      srcFiles
    });
  }

  return {
    listCards,
    getCard,
    saveCard,
    deleteCard,
    exportCardBundle,
    importCardFromPackage
  };
}

export const defaultCardStore = createCardStore();
