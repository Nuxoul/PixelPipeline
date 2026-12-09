/**
 * Curated Community PixelFX Presets and Audio Recipe metadata.
 * All user-visible display strings resolve through i18n at call time so they
 * follow the active UI language; ids and structural data stay language-neutral.
 */
import i18n from "@ui/i18n";

export type VfxLifecyclePhase = "anticipation" | "process" | "dissipation" | "composite";

export type VfxThemeCategory =
  | "melee"
  | "weapon_martial"
  | "fire"
  | "explosion_impact"
  | "lightning"
  | "ice"
  | "arcane"
  | "holy"
  | "shadow"
  | "water_nature_scifi";

export interface VfxThemeMeta {
  id: VfxThemeCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export interface VfxLifecyclePhaseMeta {
  id: VfxLifecyclePhase;
  label: string;
  shortLabel: string;
  subtitle: string;
  timingHint: string;
}

const THEME_IDS: VfxThemeCategory[] = [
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

const PHASE_IDS: VfxLifecyclePhase[] = ["anticipation", "process", "dissipation", "composite"];

export function getVfxThemeCategories(): VfxThemeMeta[] {
  return THEME_IDS.map(id => ({
    id,
    label: i18n.t(`themes.${id}.label`),
    shortLabel: i18n.t(`themes.${id}.shortLabel`),
    description: i18n.t(`themes.${id}.description`)
  }));
}

export function getVfxLifecyclePhases(): VfxLifecyclePhaseMeta[] {
  return PHASE_IDS.map(id => ({
    id,
    label: i18n.t(`phases.${id}.label`),
    shortLabel: i18n.t(`phases.${id}.shortLabel`),
    subtitle: i18n.t(`phases.${id}.subtitle`),
    timingHint: i18n.t(`phases.${id}.timingHint`)
  }));
}

/**
 * Curated ready-to-enable open-source PixelFX presets (zero manual code copy needed!).
 * name / summary / tags resolve via i18n; trigger / markdown / code stay as authored content.
 */
export interface CommunityPixelfxPreset {
  id: string;
  name: string;
  trigger: string;
  phase: VfxLifecyclePhase;
  paletteId: string;
  summary: string;
  tags: string[];
  markdown: string;
  code: string;
}

const PRESET_RAW: Array<Omit<CommunityPixelfxPreset, "name" | "summary" | "tags">> = [
  {
    id: "pfx_plasma_burst",
    trigger: "等离子",
    phase: "dissipation",
    paletteId: "elem_thunder",
    markdown: "# 像素等离子爆冲\n前 20% 极速膨胀并点亮 L6 亮核，中后期以极坐标旋转碎点与高频抖动消散。",
    code: "ctx.arc(64, 64, 24, 0, Math.PI * 2); // radial plasma burst with sin/cos easeOut"
  },
  {
    id: "pfx_arcade_fire_pillar",
    trigger: "火柱",
    phase: "process",
    paletteId: "elem_fire",
    markdown: "# 复古街机烈焰柱\n纵向分形噪声侵蚀边缘，底部保留宽厚热浪基座，顶部火星逐帧飘散。",
    code: "ctx.fillRect(48, 20, 32, 88); // vertical fire fbm noise particle rise"
  },
  {
    id: "pfx_geo_arc_ring",
    trigger: "聚能环",
    phase: "anticipation",
    paletteId: "azure",
    markdown: "# 极简几何聚能环\n外圈 L5 锐利细线向内坍缩，聚点瞬间叠加十字星芒预兆爆发。",
    code: "ctx.arc(64, 64, 34, 0, Math.PI * 2); // crisp geometric ring velocity trail"
  }
];

export function getCommunityPixelfxPresets(): CommunityPixelfxPreset[] {
  return PRESET_RAW.map(p => ({
    ...p,
    name: i18n.t(`presets.${p.id}.name`),
    summary: i18n.t(`presets.${p.id}.summary`),
    tags: String(i18n.t(`presets.${p.id}.tags`)).split(",")
  }));
}

/**
 * Human-readable labels for physical audio presets (no raw English IDs in UI).
 */
export function getAudioRecipeLabel(id: string): string {
  return i18n.t(`audioRecipes.${id}`, { defaultValue: id });
}
