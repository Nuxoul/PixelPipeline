import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Copy,
  Download,
  FileInput,
  Flame,
  Layers,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wind,
  X,
  Zap
} from "lucide-react";
import { IndexSurface } from "@sdk/core/index-surface.js";
import { composeSurface } from "@sdk/core/compositor.js";
import { compileVfxFile } from "@sdk/core/vfx-file.js";
import { renderClip } from "@sdk/core/pipeline.js";
import {
  clamp,
  easeInOutCubic,
  easeOutCubic,
  fbm2,
  hash2,
  lerp,
  mulberry32,
  noise2,
  smoothstep
} from "@sdk/core/math.js";
import * as PIXELFX_KIT from "@sdk/core/pixelfx-kit.js";
import {
  getCommunityPixelfxPresets,
  getVfxLifecyclePhases,
  getVfxThemeCategories,
  type CommunityPixelfxPreset,
  type VfxLifecyclePhase,
  type VfxLifecyclePhaseMeta,
  type VfxThemeCategory,
  type VfxThemeMeta
} from "@ui/config/studio-modules";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";

const CARD_PALETTE_HINTS: Record<string, string> = {
  magic_circle: "amethyst",
  charge_implosion: "elem_void",
  blade_draw_glint: "azure",
  rune_lock_telegraph: "crimson",
  crescent_slash: "azure",
  fist: "elem_fire",
  lightning_strike: "elem_thunder",
  sword: "elem_holy",
  piercing_beam: "elem_ice",
  shockwave: "jade",
  impact_cross_burst: "aurum",
  ember_dissolve_plume: "elem_fire",
  rift_shatter_fade: "amethyst",
  crimson_cross_finale: "crimson"
};

function getPhaseMetaMap(): Record<VfxLifecyclePhase, VfxLifecyclePhaseMeta> {
  return getVfxLifecyclePhases().reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<VfxLifecyclePhase, VfxLifecyclePhaseMeta>);
}

function getThemeMetaMap(): Record<VfxThemeCategory, VfxThemeMeta> {
  return getVfxThemeCategories().reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<VfxThemeCategory, VfxThemeMeta>);
}

function resolveCardThemeCategory(card: any): VfxThemeCategory {
  const raw = String(card?.themeCategory || "").trim().toLowerCase() as VfxThemeCategory;
  if (raw && raw in getThemeMetaMap()) return raw;
  const hay = `${card?.id || ""} ${card?.name || ""} ${card?.subCategory || ""} ${(card?.tags || []).join(" ")}`.toLowerCase();
  if (/sword|fist|hammer|finale|剑|拳|重锤|绝杀/.test(hay)) return "weapon_martial";
  if (/slash|cleave|claw|thrust|scythe|blade|draw|斩|刀|利爪|突刺|镰|拔刀|月牙/.test(hay)) return "melee";
  if (/fire|flame|meteor|tornado|spirit_flame|火|焰|熔岩|陨石|幽火/.test(hay)) return "fire";
  if (/lightning|thunder|zap|volt|雷|电|闪电/.test(hay)) return "lightning";
  if (/ice|frost|blizzard|snow|冰|霜|雪|寒/.test(hay)) return "ice";
  if (/holy|smite|heal|feather|halo|blessing|圣|治愈|羽/.test(hay)) return "holy";
  if (/shadow|void|black_hole|eclipse|dark_exp|tendril|暗影|黑洞|虚空|日蚀|触须/.test(hay)) return "shadow";
  if (/arcane|magic_circle|rune|spell|star_fall|rift|法阵|符文|奥术|星陨|预警|裂隙/.test(hay)) return "arcane";
  if (/water|whirlpool|earth|poison|emp|portal|beam|laser|scifi|水|地刺|毒雾|电磁|传送|光束|科幻/.test(hay)) return "water_nature_scifi";
  return "explosion_impact";
}

function resolveCardPhase(card: any): VfxLifecyclePhase {
  const raw = String(card?.phase || "").trim().toLowerCase();
  if (raw === "anticipation" || raw === "process" || raw === "dissipation" || raw === "composite") {
    return raw;
  }
  const hay = `${card?.id || ""} ${card?.name || ""} ${card?.category || ""} ${(card?.tags || []).join(" ")} ${card?.summary || ""}`.toLowerCase();
  if (/复合|三段|绝杀|composite|finale/.test(hay)) return "composite";
  if (/起势|蓄力|聚气|法阵|预警|锁敌|拔刀|寒芒|charge|rune|circle|telegraph|anticipation/.test(hay)) return "anticipation";
  if (/消散|冲击波|气浪|波纹|受击|爆裂|灰烬|烟散|裂隙|碎晶|shockwave|burst|impact|dissolve|shatter/.test(hay)) return "dissipation";
  return "process";
}

function PhaseIcon({ phase, size = 12 }: { phase: VfxLifecyclePhase; size?: number }) {
  if (phase === "anticipation") return <Zap size={size} />;
  if (phase === "process") return <Flame size={size} />;
  if (phase === "dissipation") return <Wind size={size} />;
  return <Layers size={size} />;
}

// Module-level bounded LRU cache of pre-baked 128x128 looping RGBA frames per card ID
const MAX_CARD_FRAME_CACHE = 48;
const cardFramesCache = new Map<string, Uint8ClampedArray[]>();

function putFramesCache(key: string, frames: Uint8ClampedArray[]) {
  if (cardFramesCache.has(key)) cardFramesCache.delete(key);
  cardFramesCache.set(key, frames);
  while (cardFramesCache.size > MAX_CARD_FRAME_CACHE) {
    const oldest = cardFramesCache.keys().next().value;
    if (oldest !== undefined) cardFramesCache.delete(oldest);
    else break;
  }
}

function pickPaletteRgb(registry: any, paletteId: string) {
  const pal = registry?.get("palette", paletteId) || registry?.get("palette", "azure");
  return (
    pal?.rgb || [
      [14, 16, 28],
      [28, 44, 78],
      [42, 86, 152],
      [64, 148, 224],
      [112, 206, 255],
      [194, 240, 255],
      [255, 255, 255]
    ]
  );
}

function hasVisiblePixels(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 16) {
    if (rgba[i] > 10) return true;
  }
  return false;
}

function renderBodySampleFrames(
  sample: { draw: (s: any, t: number) => any; durationSec?: number },
  rgb: number[][],
  frameCount = 26
): Uint8ClampedArray[] {
  const dur = Number(sample?.durationSec) > 0.12 ? Number(sample.durationSec) : 1.0;
  const raw: Uint8ClampedArray[] = [];
  for (let f = 0; f < frameCount; f++) {
    const t = (0.02 + (f / Math.max(1, frameCount - 1)) * 0.94) * dur;
    const surf = new IndexSurface(128, 128);
    try {
      sample.draw(surf, t);
    } catch {}
    const front = new Uint8ClampedArray(128 * 128 * 4);
    const back = new Uint8ClampedArray(128 * 128 * 4);
    composeSurface(surf, [rgb], front, back, 0.92);
    for (let i = 0; i < back.length; i += 4) {
      if (front[i + 3] > 0) {
        back[i] = front[i];
        back[i + 1] = front[i + 1];
        back[i + 2] = front[i + 2];
        back[i + 3] = front[i + 3];
      }
    }
    raw.push(back);
  }
  const nonBlank = raw.filter(hasVisiblePixels);
  return nonBlank.length >= 4 ? nonBlank : raw;
}

function tryCompileUserDrawCode(code: string): { draw: (s: any, t: number) => any; durationSec?: number } | null {
  if (!code || !/draw\s*\(/.test(code)) return null;
  try {
    const exportedNames: string[] = [];
    const cleaned = code
      .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
      .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, "")
      .replace(/export\s+default\s+/g, "const __default_export__ = ")
      .replace(/export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/g, (_, name) => {
        exportedNames.push(name);
        return `const ${name}`;
      })
      .replace(/export\s+function\s+([A-Za-z0-9_$]+)/g, (_, name) => {
        exportedNames.push(name);
        return `function ${name}`;
      });
    const probeList = [
      "typeof __default_export__ !== 'undefined' ? __default_export__ : null",
      ...exportedNames.map(n => `typeof ${n} !== 'undefined' ? ${n} : null`),
      "typeof draw === 'function' ? { draw } : null"
    ];
    const body = `${cleaned}\nconst __candidates__ = [${probeList.join(", ")}];\nfor (const c of __candidates__) { if (c && typeof c.draw === "function") return c; }\nreturn null;`;
    const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const easeInCubic = (t: number) => Math.pow(clamp(t), 3);
    const easeOutQuad = (t: number) => 1 - (1 - clamp(t)) * (1 - clamp(t));
    const scope: Record<string, any> = {
      clamp,
      lerp,
      smoothstep,
      easeOutCubic,
      easeInCubic,
      easeInOutCubic,
      easeInOutQuad,
      easeOutQuad,
      mulberry32,
      hash2,
      noise2,
      valueNoise2: noise2,
      fbm2,
      ...PIXELFX_KIT
    };
    const argNames = Object.keys(scope);
    const argVals = Object.values(scope);
    const fn = new Function(...argNames, body);
    const obj = fn(...argVals);
    if (obj && typeof obj.draw === "function") return obj;
    return null;
  } catch {
    return null;
  }
}

function renderArchetypeFallbackFrames(card: any, registry: any, frameCount = 24): Uint8ClampedArray[] {
  const seedBase = `${card.id || ""}_${card.name || ""}`.split("").reduce((a, c) => a + c.charCodeAt(0), 17);
  const text = `${card.name || ""} ${(card.tags || []).join(" ")} ${(card.triggers || []).join(" ")} ${card.summary || ""}`.toLowerCase();
  let paletteId = card.paletteId || "azure";
  if (!card.paletteId) {
    if (/火|焰|爆|fire|flame|boom/.test(text)) paletteId = "elem_fire";
    else if (/雷|电|闪|volt|light|thunder/.test(text)) paletteId = "elem_thunder";
    else if (/暗|影|紫|法|阵|arcane|shadow|void|portal/.test(text)) paletteId = "amethyst";
    else if (/毒|愈|绿|风|jade|heal|wind/.test(text)) paletteId = "jade";
    else if (/金|圣|剑|gold|holy|sword/.test(text)) paletteId = "elem_holy";
  }

  const rgb = pickPaletteRgb(registry, paletteId);
  const phase = resolveCardPhase(card);

  const sample = {
    durationSec: 0.9,
    draw(surf: any, t: number) {
      const u = clamp(t / 0.9);
      const cx = 64, cy = 64;
      const rng = mulberry32(seedBase + Math.floor(u * 24) * 13);
      if (phase === "anticipation") {
        const pull = easeOutCubic(u);
        const r = lerp(44, 6, pull);
        surf.ring(cx, cy, r, r * 0.65, 2.8, 6, 4, 2);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + u * 3.2;
          surf.quadRibbon(
            [cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12) * 0.65],
            [cx + Math.cos(a + 0.4) * (r * 0.6), cy + Math.sin(a + 0.4) * (r * 0.6) * 0.65],
            [cx, cy],
            0.4, 1.8, 2.2, 2, 4, 6
          );
        }
        surf.glint(cx, cy, 24 * u, 14 * u);
      } else if (phase === "process") {
        const sweep = smoothstep(clamp(u / 0.72));
        const fade = 1 - smoothstep(clamp((u - 0.48) / 0.52));
        const a0 = -2.2 + sweep * 0.8;
        const a1 = -2.1 + sweep * 3.4;
        for (let i = 0; i <= 32; i++) {
          const f = i / 32;
          const a = lerp(a0, a1, f);
          const w = Math.sin(f * Math.PI) * 8 * fade;
          if (w > 0.5) {
            surf.disk(cx + Math.cos(a) * 38, cy + Math.sin(a) * 30, w, f > 0.7 ? 6 : 4, Math.cos(a), Math.sin(a));
          }
        }
      } else {
        const fade = 1 - smoothstep(clamp((u - 0.35) / 0.65));
        const rad = lerp(6, 42, easeOutCubic(u));
        surf.ring(cx, cy, rad, rad * 0.72, lerp(4.2, 0.9, u), u < 0.35 ? 6 : 5, 4, 2);
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2 + (rng() - 0.5) * 0.25;
          const dist = 8 + easeOutCubic(u) * (24 + (i % 4) * 7);
          if (fade > 0.1) surf.disk(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, Math.max(0.8, 2.6 * fade), i % 3 === 0 ? 6 : 4);
        }
      }
      surf.addLight(cx, cy, 28, 0.75 * (1 - u * 0.4));
      surf.addDarkRim(2);
    }
  };
  return renderBodySampleFrames(sample, rgb, frameCount);
}

async function resolveCardFrames(card: any, registry: any): Promise<Uint8ClampedArray[]> {
  const cacheKey = `${card.id}:${card.paletteId || ""}:${card.updatedAt || "v28"}`;
  if (cardFramesCache.has(cacheKey)) {
    const hit = cardFramesCache.get(cacheKey)!;
    putFramesCache(cacheKey, hit);
    return hit;
  }

  try {
    const full = await getHostBridge().getCard?.(card.id);
    const preferredPalette = card.paletteId || full?.paletteId || CARD_PALETTE_HINTS[card.id] || "azure";
    const srcVals = Object.values<string>(full?.srcFiles || {});
    for (const code of srcVals) {
      const compiledObj = tryCompileUserDrawCode(code);
      if (compiledObj) {
        const frames = renderBodySampleFrames(compiledObj, pickPaletteRgb(registry, preferredPalette), 24);
        putFramesCache(cacheKey, frames);
        return frames;
      }
    }

    if (full?.topology?.nodes?.length) {
      const fakeFile = {
        format: "vfx-file/1",
        id: `preview_${card.id}`,
        name: card.name,
        elements: [],
        pipeline: "pixel",
        playback: { mode: "oneshot", frames: 20, fps: 24 },
        anchor: { type: "weapon" },
        graph: {
          nodes: full.topology.nodes,
          wires: full.topology.wires || []
        },
        stage: {}
      };
      const compiled = compileVfxFile(fakeFile, registry);
      const render = renderClip(compiled, registry);
      if (render?.frames?.length) {
        const frames = render.frames.map((fr: any) => {
          const out = new Uint8ClampedArray(128 * 128 * 4);
          out.set(fr.back);
          for (let i = 0; i < out.length; i += 4) {
            if (fr.front[i + 3] > 0) {
              out[i] = fr.front[i];
              out[i + 1] = fr.front[i + 1];
              out[i + 2] = fr.front[i + 2];
              out[i + 3] = fr.front[i + 3];
            }
          }
          return out;
        });
        putFramesCache(cacheKey, frames);
        return frames;
      }
    }
  } catch {}

  const frames = renderArchetypeFallbackFrames(card, registry, 24);
  putFramesCache(cacheKey, frames);
  return frames;
}

const CardLoopCanvas: React.FC<{ card: any; registry: any; size?: number }> = React.memo(({ card, registry, size = 148 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  const [hasEntered, setHasEntered] = useState(typeof IntersectionObserver === "undefined");
  const framesRef = useRef<Uint8ClampedArray[] | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      entries => {
        const isIn = Boolean(entries[0]?.isIntersecting);
        setVisible(isIn);
        if (isIn) setHasEntered(true);
      },
      { rootMargin: "140px", threshold: 0.01 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEntered) return;
    let cancelled = false;
    let frameIdx = 0;
    let timerId: ReturnType<typeof setInterval> | null = null;

    const paint = (frames: Uint8ClampedArray[], idx: number) => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const rgba = frames[idx % frames.length];
      if (!rgba) return;
      ctx.clearRect(0, 0, 128, 128);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), 128, 128), 0, 0);
    };

    (async () => {
      const frames = await resolveCardFrames(card, registry);
      if (cancelled || !frames.length) return;
      framesRef.current = frames;
      const stagger = `${card.id || ""}`.split("").reduce((a, ch) => a + ch.charCodeAt(0), 0) % frames.length;
      frameIdx = stagger;
      paint(frames, frameIdx);
      if (!visible) return;
      timerId = setInterval(() => {
        frameIdx = (frameIdx + 1) % frames.length;
        paint(frames, frameIdx);
      }, 60);
    })();

    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
    };
  }, [card.id, card.paletteId, card.updatedAt, registry, visible, hasEntered]);

  return (
    <canvas
      ref={canvasRef}
      width={128}
      height={128}
      className="v2-gallery-canvas"
      style={{ width: size, height: size }}
    />
  );
});

export const ReferenceGalleryView: React.FC = () => {
  const { t } = useTranslation();
  const cards = useStudioStore(s => s.cards);
  const registry = useStudioStore(s => s.registry);
  const refreshCards = useStudioStore(s => s.refreshCards);
  const setActiveSection = useStudioStore(s => s.setActiveSection);
  const showToast = useStudioStore(s => s.showToast);

  const [query, setQuery] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<"all" | VfxLifecyclePhase>("all");
  const [themeFilter, setThemeFilter] = useState<"all" | VfxThemeCategory>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "builtin" | "user" | "community">("all");
  const [selectedCard, setSelectedCard] = useState<any | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhase, setEditPhase] = useState<VfxLifecyclePhase>("process");
  const [editThemeCategory, setEditThemeCategory] = useState<VfxThemeCategory>("melee");
  const [editSubCategory, setEditSubCategory] = useState("");
  const [editPaletteId, setEditPaletteId] = useState("azure");
  const [editTriggers, setEditTriggers] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editCot, setEditCot] = useState("");
  const [editCode, setEditCode] = useState("");
  const [saving, setSaving] = useState(false);

  const availablePalettes = useMemo(() => {
    const list = registry?.list?.("palette") || [];
    return list.length
      ? list
      : [
          { id: "azure", name: t("gallery.palettes.azure") },
          { id: "crimson", name: t("gallery.palettes.crimson") },
          { id: "aurum", name: t("gallery.palettes.aurum") },
          { id: "amethyst", name: t("gallery.palettes.amethyst") },
          { id: "jade", name: t("gallery.palettes.jade") },
          { id: "elem_fire", name: t("gallery.palettes.elem_fire") },
          { id: "elem_ice", name: t("gallery.palettes.elem_ice") },
          { id: "elem_thunder", name: t("gallery.palettes.elem_thunder") },
          { id: "elem_void", name: t("gallery.palettes.elem_void") },
          { id: "elem_holy", name: t("gallery.palettes.elem_holy") }
        ];
  }, [registry, t]);

  const normalizedCards = useMemo(
    () =>
      (cards || []).map(c => ({
        ...c,
        phase: resolveCardPhase(c),
        themeCategory: resolveCardThemeCategory(c)
      })),
    [cards]
  );

  const sourcePool = useMemo(
    () =>
      sourceFilter === "builtin"
        ? normalizedCards.filter(c => c.builtin)
        : sourceFilter === "user"
          ? normalizedCards.filter(c => !c.builtin)
          : normalizedCards,
    [normalizedCards, sourceFilter]
  );

  const phaseCounts = useMemo(() => {
    const counts: Record<VfxLifecyclePhase, number> = {
      anticipation: 0,
      process: 0,
      dissipation: 0,
      composite: 0
    };
    const pool = themeFilter === "all" ? sourcePool : sourcePool.filter(c => c.themeCategory === themeFilter);
    for (const c of pool) {
      counts[c.phase as VfxLifecyclePhase] = (counts[c.phase as VfxLifecyclePhase] || 0) + 1;
    }
    return counts;
  }, [sourcePool, themeFilter]);

  const themeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const pool = phaseFilter === "all" ? sourcePool : sourcePool.filter(c => c.phase === phaseFilter);
    for (const c of pool) {
      counts[c.themeCategory] = (counts[c.themeCategory] || 0) + 1;
    }
    return counts;
  }, [sourcePool, phaseFilter]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourcePool.filter(c => {
      if (phaseFilter !== "all" && c.phase !== phaseFilter) return false;
      if (themeFilter !== "all" && c.themeCategory !== themeFilter) return false;
      if (q) {
        const phaseLabel = getPhaseMetaMap()[c.phase as VfxLifecyclePhase]?.label || "";
        const themeLabel = getThemeMetaMap()[c.themeCategory as VfxThemeCategory]?.label || "";
        const hay = `${c.name} ${c.id} ${phaseLabel} ${themeLabel} ${c.subCategory || ""} ${c.summary || ""} ${(c.triggers || []).join(" ")} ${(c.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sourcePool, query, phaseFilter, themeFilter, t]);

  const filteredCommunity = useMemo(() => {
    const q = query.trim().toLowerCase();
    return getCommunityPixelfxPresets().filter(p => {
      if (phaseFilter !== "all" && p.phase !== phaseFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.trigger} ${p.summary} ${(p.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [query, phaseFilter, t]);

  const groupedSections = useMemo(() => {
    if (phaseFilter !== "all" || themeFilter !== "all" || query.trim()) return null;
    return getVfxLifecyclePhases().map(meta => ({
      meta,
      items: filteredCards.filter(c => c.phase === meta.id)
    })).filter(sec => sec.items.length > 0);
  }, [filteredCards, phaseFilter, themeFilter, query, t]);

  const openCardEditor = async (card: any) => {
    try {
      const full = (await getHostBridge().getCard?.(card.id)) || card;
      const phase = resolveCardPhase(full);
      const themeCat = resolveCardThemeCategory(full);
      setSelectedCard({ ...full, phase, themeCategory: themeCat });
      setEditName(full.name || "");
      setEditPhase(phase);
      setEditThemeCategory(themeCat);
      setEditSubCategory(full.subCategory || "");
      setEditPaletteId(full.paletteId || CARD_PALETTE_HINTS[full.id] || "azure");
      setEditTriggers((full.triggers || []).join(", "));
      setEditTags((full.tags || []).join(", "));
      setEditSummary(full.summary || "");
      setEditCot(full.designCot || "");
      const firstCode = Object.values<string>(full.srcFiles || {})[0] || "";
      setEditCode(firstCode);
    } catch (err: any) {
      console.error("[gallery] read card detail failed", err);
      showToast(t("gallery.toastReadFailed"));
    }
  };

  const handleUseInWorkbench = (card: any) => {
    const trig = card.triggers?.[0] || card.id;
    setActiveSection("workbench");
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent("vfx-insert-mention", { detail: { trigger: trig } }));
    }, 60);
    showToast(t("gallery.toastInserted", { trigger: trig }));
  };

  const handleSaveEditedCard = async (asClone = false) => {
    if (!selectedCard) return;
    setSaving(true);
    try {
      const triggers = editTriggers
        .split(/[,，\s]+/)
        .map(s => s.replace(/^@/, "").trim())
        .filter(Boolean);
      const tags = editTags
        .split(/[,，\s]+/)
        .map(s => s.trim())
        .filter(Boolean);

      const payload: any = {
        id: asClone || selectedCard.builtin ? `${selectedCard.id}_copy_${Date.now().toString(36).slice(-3)}` : selectedCard.id,
        name: editName.trim() || selectedCard.name,
        phase: editPhase,
        themeCategory: editThemeCategory,
        subCategory: editSubCategory.trim(),
        paletteId: editPaletteId,
        triggers: triggers.length ? triggers : [selectedCard.id],
        tags,
        summary: editSummary.trim(),
        designCot: editCot,
        topology: selectedCard.topology || null,
        sourceFiles: editCode.trim() ? { "reference.js": editCode } : selectedCard.srcFiles || {},
        sourceType: "user"
      };
      const res = await getHostBridge().saveCard?.(payload);
      cardFramesCache.clear();
      await refreshCards();
      if (res?.card) setSelectedCard({ ...res.card, phase: resolveCardPhase(res.card) });
      showToast(asClone || selectedCard.builtin ? t("gallery.toastCloned", { name: payload.name }) : t("gallery.toastSavedCard", { name: payload.name }));
    } catch (err: any) {
      console.error("[gallery] save card failed", err);
      showToast(t("gallery.toastSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCard = async (card: any) => {
    if (card.builtin) {
      showToast(t("gallery.toastBuiltinLocked"));
      return;
    }
    if (!window.confirm(t("gallery.confirmDeleteCard", { name: card.name }))) return;
    try {
      await getHostBridge().deleteCard?.(card.id);
      if (selectedCard?.id === card.id) setSelectedCard(null);
      await refreshCards();
      showToast(t("gallery.toastDeletedCard", { name: card.name }));
    } catch (err: any) {
      console.error("[gallery] delete card failed", err);
      showToast(t("gallery.toastDeleteFailed"));
    }
  };

  const handleExportCard = async (card: any) => {
    try {
      const bundle = await getHostBridge().exportCardBundle?.(card.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${card.id}.vfxcard.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(t("gallery.toastExportedCard", { file: `${card.id}.vfxcard.json` }));
    } catch (err: any) {
      console.error("[gallery] export card failed", err);
      showToast(t("gallery.toastExportFailed"));
    }
  };

  const isPresetInstalled = (trigger: string) =>
    (cards || []).some(c => (c.triggers || []).includes(trigger));

  const handleEnableCommunityPreset = async (preset: CommunityPixelfxPreset) => {
    try {
      await getHostBridge().importPixelfxSample?.({
        name: preset.name,
        triggers: [preset.trigger],
        phase: preset.phase,
        paletteId: preset.paletteId,
        markdown: preset.markdown,
        code: preset.code
      });
      await refreshCards();
      showToast(t("gallery.toastPresetEnabled", { name: preset.name, trigger: preset.trigger }));
    } catch (err: any) {
      console.error("[gallery] enable preset failed", err);
      showToast(t("gallery.toastEnableFailed"));
    }
  };

  const renderCardTile = (c: any) => {
    const isSelected = selectedCard?.id === c.id;
    const phase = resolveCardPhase(c);
    const phaseMeta = getPhaseMetaMap()[phase];
    const themeMeta = getThemeMetaMap()[resolveCardThemeCategory(c)];
    return (
      <div
        key={c.id}
        className={`v2-gallery-card ${isSelected ? "selected" : ""}`}
        onClick={() => openCardEditor(c)}
      >
        <div className="v2-gallery-stage">
          <CardLoopCanvas card={c} registry={registry} size={140} />
          <span className={`v2-gallery-phase-badge phase-${phase}`}>
            <PhaseIcon phase={phase} size={10} />
            <span>{phaseMeta.shortLabel}</span>
          </span>
          <span className={`v2-gallery-badge right ${c.builtin ? "" : "custom"}`}>
            {themeMeta?.shortLabel ? `${themeMeta.shortLabel}·` : ""}{c.subCategory || (c.builtin ? t("gallery.builtinBadge") : t("gallery.myAssetBadge"))}
          </span>
        </div>

        <div className="v2-gallery-info">
          <div className="v2-gallery-card-head">
            <span className="v2-gallery-card-name" title={c.name}>
              {c.name}
            </span>
            <span className="mono v2-gallery-trig">@{c.triggers?.[0] || c.id}</span>
          </div>
          <p className="v2-gallery-desc">{c.summary || t("gallery.descFallback")}</p>

          {(c.tags || []).length > 0 && (
            <div className="v2-gallery-tags">
              {(c.tags || []).slice(0, 3).map((tag: string) => (
                <span key={tag} className="v2-gallery-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="v2-gallery-actions" onClick={e => e.stopPropagation()}>
            <button
              className="v2-btn sm lime"
              style={{ flex: 1 }}
              onClick={() => handleUseInWorkbench(c)}
            >
              <Sparkles size={11} />
              <span>{t("gallery.useInWorkbench")}</span>
            </button>
            <button
              className="v2-btn icon sm"
              title={t("gallery.editHint")}
              onClick={() => openCardEditor(c)}
            >
              <Pencil size={11} />
            </button>
            <button
              className="v2-btn icon sm"
              title={t("gallery.exportHint")}
              onClick={() => handleExportCard(c)}
            >
              <Download size={11} />
            </button>
            {!c.builtin && (
              <button
                className="v2-btn icon sm danger"
                title={t("gallery.deleteHint")}
                onClick={() => handleDeleteCard(c)}
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const totalPoolCount =
    sourceFilter === "builtin"
      ? normalizedCards.filter(c => c.builtin).length
      : sourceFilter === "user"
        ? normalizedCards.filter(c => !c.builtin).length
        : normalizedCards.length;

  return (
    <div className="v2-page-shell">
      {/* Gallery Header */}
      <header className="v2-page-header">
        <div>
          <h1 className="v2-page-title">{t("gallery.pageTitle")}</h1>
          <p className="v2-page-sub">
            {t("gallery.pageSub")}
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            className="v2-btn"
            onClick={() => window.dispatchEvent(new CustomEvent("vfx-open-card-modal", { detail: { mode: "import" } }))}
          >
            <FileInput size={13} />
            <span>{t("gallery.importBtn")}</span>
          </button>
          <button
            className="v2-btn lime"
            onClick={() => window.dispatchEvent(new CustomEvent("vfx-open-card-modal", { detail: { mode: "save" } }))}
          >
            <Plus size={13} />
            <span>{t("gallery.saveCurrentBtn")}</span>
          </button>
        </div>
      </header>

      {/* Dual-Axis Filter Toolbar: Lifecycle Phases + Source & Search */}
      <div className="v2-gallery-toolbar">
        <div className="v2-phase-tabs" role="tablist" aria-label={t("gallery.phaseTabsAria")}>
          <button
            type="button"
            role="tab"
            aria-selected={phaseFilter === "all"}
            className={`v2-phase-tab ${phaseFilter === "all" ? "active" : ""}`}
            onClick={() => setPhaseFilter("all")}
          >
            <span>{t("gallery.allPhases")}</span>
            <span className="v2-phase-count">{sourceFilter === "community" ? getCommunityPixelfxPresets().length : totalPoolCount}</span>
          </button>
          {getVfxLifecyclePhases().map(meta => {
            const count =
              sourceFilter === "community"
                ? getCommunityPixelfxPresets().filter(p => p.phase === meta.id).length
                : phaseCounts[meta.id] || 0;
            return (
              <button
                key={meta.id}
                type="button"
                role="tab"
                aria-selected={phaseFilter === meta.id}
                className={`v2-phase-tab phase-${meta.id} ${phaseFilter === meta.id ? "active" : ""}`}
                onClick={() => setPhaseFilter(meta.id)}
                title={`${meta.subtitle}（${meta.timingHint}）`}
              >
                <PhaseIcon phase={meta.id} size={12} />
                <span>{meta.label}</span>
                <span className="v2-phase-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="v2-gallery-toolbar-right">
          <div className="v2-search-box">
            <Search size={13} color="var(--text-3)" />
            <input
              className="v2-input"
              style={{ border: "none", background: "transparent", flex: 1 }}
              placeholder={t("gallery.searchPlaceholder")}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>

          <div className="v2-mode-seg">
            {[
              { id: "all", label: t("gallery.sourceAll", { count: normalizedCards.length }) },
              { id: "builtin", label: t("gallery.sourceBuiltin", { count: normalizedCards.filter(c => c.builtin).length }) },
              { id: "user", label: t("gallery.sourceUser", { count: normalizedCards.filter(c => !c.builtin).length }) },
              { id: "community", label: t("gallery.sourceCommunity", { count: getCommunityPixelfxPresets().length }) }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                className={`v2-mode-btn ${sourceFilter === tab.id ? "active" : ""}`}
                onClick={() => setSourceFilter(tab.id as any)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Axis 2: 10 Theme Category Pills */}
        {sourceFilter !== "community" && (
          <div className="v2-theme-strip" role="tablist" aria-label={t("gallery.themeStripAria")}>
            <button
              type="button"
              role="tab"
              aria-selected={themeFilter === "all"}
              className={`v2-theme-pill ${themeFilter === "all" ? "active" : ""}`}
              onClick={() => setThemeFilter("all")}
            >
              <span>{t("gallery.allThemes")}</span>
              <span className="v2-phase-count">
                {phaseFilter === "all" ? sourcePool.length : phaseCounts[phaseFilter] || 0}
              </span>
            </button>
            {getVfxThemeCategories().map(tMeta => {
              const cnt = themeCounts[tMeta.id] || 0;
              return (
                <button
                  key={tMeta.id}
                  type="button"
                  role="tab"
                  aria-selected={themeFilter === tMeta.id}
                  className={`v2-theme-pill ${themeFilter === tMeta.id ? "active" : ""}`}
                  onClick={() => setThemeFilter(tMeta.id)}
                  title={tMeta.description}
                >
                  <span>{tMeta.label}</span>
                  <span className="v2-phase-count">{cnt}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Content Split: Lifecycle Grouped Grid + Optional Right Asset Manager Drawer */}
      <div className={`v2-gallery-layout ${selectedCard ? "with-drawer" : ""}`}>
        <div className="v2-scroll" style={{ padding: "18px 24px 32px" }}>
          {sourceFilter === "community" ? (
            <div className="v2-gallery-grid">
              {filteredCommunity.map(p => {
                const installed = isPresetInstalled(p.trigger);
                const phaseMeta = getPhaseMetaMap()[p.phase];
                return (
                  <div key={p.id} className="v2-gallery-card">
                    <div className="v2-gallery-stage">
                      <CardLoopCanvas
                        card={{
                          id: p.id,
                          name: p.name,
                          phase: p.phase,
                          paletteId: p.paletteId,
                          triggers: [p.trigger],
                          summary: p.summary,
                          tags: p.tags
                        }}
                        registry={registry}
                        size={140}
                      />
                      <span className={`v2-gallery-phase-badge phase-${p.phase}`}>
                        <PhaseIcon phase={p.phase} size={10} />
                        <span>{phaseMeta.shortLabel}</span>
                      </span>
                      <span className="v2-gallery-badge right">{t("gallery.communityBadge")}</span>
                    </div>
                    <div className="v2-gallery-info">
                      <div className="v2-gallery-card-head">
                        <span className="v2-gallery-card-name">{p.name}</span>
                        <span className="mono v2-gallery-trig">@{p.trigger}</span>
                      </div>
                      <p className="v2-gallery-desc">{p.summary}</p>
                      <div className="v2-gallery-actions">
                        <button
                          className={`v2-btn sm ${installed ? "" : "lime"}`}
                          style={{ flex: 1 }}
                          disabled={installed}
                          onClick={() => handleEnableCommunityPreset(p)}
                        >
                          {installed ? <Check size={12} /> : <Plus size={12} />}
                          <span>{installed ? t("gallery.installedBtn") : t("gallery.installBtn")}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredCommunity.length === 0 && (
                <div style={{ gridColumn: "1 / -1", padding: 36, textAlign: "center", color: "var(--text-3)" }}>
                  {t("gallery.communityEmpty")}
                </div>
              )}
            </div>
          ) : groupedSections && groupedSections.length > 0 ? (
            <div className="v2-gallery-sections">
              {groupedSections.map((sec, idx) => (
                <section key={sec.meta.id} className="v2-gallery-section">
                  <div className="v2-gallery-section-head">
                    <div className="v2-gallery-section-title-wrap">
                      <span className={`v2-gallery-phase-badge inline phase-${sec.meta.id}`}>
                        <PhaseIcon phase={sec.meta.id} size={11} />
                        <span>0{idx + 1}</span>
                      </span>
                      <h2 className="v2-gallery-section-title">{sec.meta.label}</h2>
                      <span className="v2-gallery-section-count">{t("gallery.itemCount", { count: sec.items.length })}</span>
                    </div>
                    <div className="v2-gallery-section-meta">
                      <span>{sec.meta.subtitle}</span>
                      <span className="mono v2-gallery-section-timing">{sec.meta.timingHint}</span>
                    </div>
                  </div>
                  <div className="v2-gallery-grid">
                    {sec.items.map(renderCardTile)}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div>
              {phaseFilter !== "all" && (
                <div className="v2-gallery-phase-banner">
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className={`v2-gallery-phase-badge inline phase-${phaseFilter}`}>
                      <PhaseIcon phase={phaseFilter} size={11} />
                      <span>{getPhaseMetaMap()[phaseFilter].shortLabel}</span>
                    </span>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{getPhaseMetaMap()[phaseFilter].label}</span>
                    <span style={{ fontSize: 12, color: "var(--text-3)" }}>— {getPhaseMetaMap()[phaseFilter].subtitle}</span>
                  </div>
                  <span className="mono v2-gallery-section-timing">{getPhaseMetaMap()[phaseFilter].timingHint}</span>
                </div>
              )}
              <div className="v2-gallery-grid">
                {filteredCards.map(renderCardTile)}
                {filteredCards.length === 0 && (
                  <div style={{ gridColumn: "1 / -1", padding: 36, textAlign: "center", color: "var(--text-3)" }}>
                    {t("gallery.emptyResult")}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Asset Management Inspector Drawer */}
        {selectedCard && (
          <aside className="v2-gallery-drawer">
            <div className="v2-gallery-drawer-head">
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <Sparkles size={14} color="var(--accent-lime)" />
                <span style={{ fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t("gallery.detailTitle", { name: selectedCard.name })}
                </span>
              </div>
              <button className="v2-btn icon sm" onClick={() => setSelectedCard(null)}>
                <X size={13} />
              </button>
            </div>

            <div className="v2-scroll" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="v2-gallery-drawer-preview">
                <CardLoopCanvas
                  card={{ ...selectedCard, paletteId: editPaletteId }}
                  registry={registry}
                  size={184}
                />
              </div>

              <div className="v2-field">
                <label>{t("gallery.nameLabel")}</label>
                <input className="v2-input" value={editName} onChange={e => setEditName(e.target.value)} />
              </div>

              <div className="v2-grid-2">
                <div className="v2-field">
                  <label>{t("gallery.phaseLabel")}</label>
                  <select
                    className="v2-select"
                    value={editPhase}
                    onChange={e => setEditPhase(e.target.value as VfxLifecyclePhase)}
                  >
                    {getVfxLifecyclePhases().map(p => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="v2-field">
                  <label>{t("gallery.previewPaletteLabel")}</label>
                  <select
                    className="v2-select"
                    value={editPaletteId}
                    onChange={e => setEditPaletteId(e.target.value)}
                  >
                    {availablePalettes.map((pal: any) => (
                      <option key={pal.id} value={pal.id}>
                        {pal.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="v2-grid-2">
                <div className="v2-field">
                  <label>{t("gallery.themeLabel")}</label>
                  <select
                    className="v2-select"
                    value={editThemeCategory}
                    onChange={e => setEditThemeCategory(e.target.value as VfxThemeCategory)}
                  >
                    {getVfxThemeCategories().map(tc => (
                      <option key={tc.id} value={tc.id}>
                        {tc.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="v2-field">
                  <label>{t("gallery.subCategoryLabel")}</label>
                  <input
                    className="v2-input"
                    value={editSubCategory}
                    onChange={e => setEditSubCategory(e.target.value)}
                    placeholder={t("gallery.subCategoryPlaceholder")}
                  />
                </div>
              </div>

              <div className="v2-field">
                <label>{t("gallery.triggersLabel")}</label>
                <input className="v2-input mono" value={editTriggers} onChange={e => setEditTriggers(e.target.value)} />
              </div>

              <div className="v2-field">
                <label>{t("gallery.tagsLabel")}</label>
                <input className="v2-input" value={editTags} onChange={e => setEditTags(e.target.value)} />
              </div>

              <div className="v2-field">
                <label>{t("gallery.summaryLabel")}</label>
                <input className="v2-input" value={editSummary} onChange={e => setEditSummary(e.target.value)} />
              </div>

              <div className="v2-field">
                <label>{t("gallery.cotLabel")}</label>
                <textarea
                  className="v2-textarea mono"
                  style={{ height: 104, fontSize: 11 }}
                  value={editCot}
                  onChange={e => setEditCot(e.target.value)}
                />
              </div>

              <div className="v2-field">
                <label>{t("gallery.codeLabel")}</label>
                <textarea
                  className="v2-textarea mono"
                  style={{ height: 112, fontSize: 10.5 }}
                  value={editCode}
                  onChange={e => setEditCode(e.target.value)}
                />
              </div>
            </div>

            <div className="v2-gallery-drawer-foot">
              {!selectedCard.builtin && (
                <button className="v2-btn sm danger" onClick={() => handleDeleteCard(selectedCard)}>
                  <Trash2 size={12} />
                  <span>{t("common.delete")}</span>
                </button>
              )}
              <button
                className="v2-btn sm"
                onClick={async () => {
                  const bundle = await getHostBridge().exportCardBundle?.(selectedCard.id);
                  await navigator.clipboard?.writeText(JSON.stringify(bundle, null, 2)).catch(() => {});
                  showToast(t("gallery.toastCopiedShare"));
                }}
              >
                <Copy size={12} />
                <span>{t("cards.copyShare")}</span>
              </button>
              <button
                className="v2-btn sm lime"
                disabled={saving}
                onClick={() => handleSaveEditedCard(Boolean(selectedCard.builtin))}
              >
                <Save size={12} />
                <span>{selectedCard.builtin ? t("gallery.saveAsClone") : saving ? t("common.saving") : t("gallery.saveChanges")}</span>
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
