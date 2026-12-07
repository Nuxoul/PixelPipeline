/**
 * Palettes: 7 colors mapped to white-box levels (0 = shadow/halo rim ... 6 = hot white core).
 * Includes 7 classic palettes + 6 element palettes extracted from elements/index.js,
 * plus `generateMonotonicPalette(baseHex)` for creating custom pixel-crisp 7-step ramps.
 */
import { clamp, hexToRgb, hslToHex } from "../../core/math.js";

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return [h, s * 100, l * 100];
}

/**
 * Generate a luminance-monotonic 7-step pixel VFX palette from a single base hex color.
 * Applies subtle cool-shadow / warm-highlight hue shifting for painterly pixel depth.
 */
export function generateMonotonicPalette(baseHex = "#3b82f6") {
  const [r, g, b] = hexToRgb(baseHex);
  const [h, s] = rgbToHsl(r, g, b);
  const sat = clamp(s, 18, 96);
  // Shift dark tones slightly cooler (-14 deg) and highlights slightly warmer (+10 deg)
  return [
    hslToHex(h - 16, clamp(sat * 0.72, 10, 72), 6),   // L0 halo shadow
    hslToHex(h - 12, clamp(sat * 0.85, 14, 84), 17),  // L1 dark rim
    hslToHex(h - 6,  clamp(sat * 0.92, 18, 92), 32),  // L2 mid shadow
    hslToHex(h,      clamp(sat * 0.98, 22, 96), 49),  // L3 base midtone
    hslToHex(h + 6,  clamp(sat * 1.00, 24, 98), 66),  // L4 bright body
    hslToHex(h + 12, clamp(sat * 0.85, 20, 92), 84),  // L5 highlight
    hslToHex(h + 15, clamp(sat * 0.45, 5, 55),  97)   // L6 hot core
  ];
}

export default [
  { id: "mono", type: "palette", name: "白模", description: "中性灰阶，用于审视造型与节奏",
    colors: ["#0d0f14", "#2a2f3a", "#4a5262", "#737d90", "#a3acbd", "#d4d9e3", "#ffffff"] },
  { id: "azure", type: "palette", name: "霁蓝", description: "冷冽钢蓝刀光",
    colors: ["#070418", "#18104a", "#322596", "#2c6fe0", "#45dcff", "#bcf7ff", "#ffffff"] },
  { id: "aurum", type: "palette", name: "鎏金", description: "暖金高光",
    colors: ["#140c04", "#3d2508", "#7a4a12", "#bf7d1f", "#f0b43c", "#ffe7a3", "#fffaf0"] },
  { id: "crimson", type: "palette", name: "绯红", description: "血色刀芒",
    colors: ["#14040a", "#3d0a16", "#7a1424", "#c22a32", "#ff5a4e", "#ffb3a1", "#fff3ee"] },
  { id: "jade", type: "palette", name: "青玉", description: "温润青绿",
    colors: ["#04120f", "#0b3029", "#145a4a", "#21907a", "#4fd1ae", "#b4f5e1", "#f4fffb"] },
  { id: "amethyst", type: "palette", name: "紫晶", description: "幽紫灵能",
    colors: ["#0b0518", "#22103f", "#43207a", "#7140c2", "#a874ff", "#dcc6ff", "#fbf7ff"] },
  { id: "ink", type: "palette", name: "墨色", description: "黑白水墨",
    colors: ["#050506", "#0e0e11", "#1b1b20", "#2e2e35", "#4c4c55", "#8a8a93", "#efece4"] },
  // Extracted classic element palettes (so elements remain pure physical particle modifiers)
  { id: "elem_fire", type: "palette", name: "烈焰火", description: "炽焰色阶 · 暗红收边至金白焰心",
    colors: ["#1c0710", "#59131e", "#a8241d", "#e3561e", "#ff9524", "#ffe15e", "#fffbe0"] },
  { id: "elem_ice", type: "palette", name: "寒霜冰", description: "极寒冰蓝色阶 · 深海蓝至冰晶白",
    colors: ["#061126", "#102b59", "#1a5596", "#2c93d4", "#68e1ff", "#ccf9ff", "#ffffff"] },
  { id: "elem_thunder", type: "palette", name: "高压雷", description: "高压电紫色阶 · 雷紫至青白电弧",
    colors: ["#11072e", "#2b1670", "#4d32cc", "#4c7cf5", "#7be8ff", "#e2fcff", "#fffff0"] },
  { id: "elem_venom", type: "palette", name: "剧毒绿", description: "酸腐毒绿色阶 · 暗紫绿至荧光黄绿",
    colors: ["#130a21", "#1d3823", "#2d6e28", "#5bb828", "#a8ee36", "#e4ff82", "#fbffe0"] },
  { id: "elem_void", type: "palette", name: "虚空紫", description: "深渊暗紫色阶 · 黑曜紫至玫红折射",
    colors: ["#05010d", "#1d073b", "#4f127a", "#9924a8", "#e64292", "#ff99cc", "#fff0fa"] },
  { id: "elem_holy", type: "palette", name: "圣辉金", description: "帝王圣金色阶 · 琥珀棕至纯白神辉",
    colors: ["#1c1205", "#4a300c", "#8f5f16", "#d49a24", "#ffd24d", "#fff0a6", "#ffffff"] }
];
