/**
 * Built-in palettes (hex lists). Palettes are plain colour lists; names follow their common Lospec names.
 */
export const BUILTIN_PALETTES = [
  {
    id: "pico8", name: "PICO-8（16 色）",
    colors: ["000000", "1d2b53", "7e2553", "008751", "ab5236", "5f574f", "c2c3c7", "fff1e8", "ff004d", "ffa300", "ffec27", "00e436", "29adff", "83769c", "ff77a8", "ffccaa"]
  },
  {
    id: "sweetie16", name: "Sweetie 16",
    colors: ["1a1c2c", "5d275d", "b13e53", "ef7d57", "ffcd75", "a7f070", "38b764", "257179", "29366f", "3b5dc9", "41a6f6", "73eff7", "f4f4f4", "94b0c2", "566c86", "333c57"]
  },
  {
    id: "endesga32", name: "Endesga 32",
    colors: ["be4a2f", "d77643", "ead4aa", "e4a672", "b86f50", "733e39", "3e2731", "a22633", "e43b44", "f77622", "feae34", "fee761", "63c74d", "3e8948", "265c42", "193c3e", "124e89", "0099db", "2ce8f5", "ffffff", "c0cbdc", "8b9bb4", "5a6988", "3a4466", "262b44", "181425", "ff0044", "68386c", "b55088", "f6757a", "e8b796", "c28569"]
  },
  {
    id: "gb4", name: "Game Boy（4 色）",
    colors: ["0f380f", "306230", "8bac0f", "9bbc0f"]
  }
];

export function hexToRgb(hex) {
  const h = String(hex).replace(/^#/, "").trim();
  const v = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h.slice(0, 6), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgbToHex([r, g, b]) {
  return [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

/** Parse "#aabbcc, 112233 ..." (any separators) into a hex list. */
export function parseHexList(text) {
  return (String(text).match(/#?[0-9a-fA-F]{6}\b/g) || []).map(s => s.replace("#", "").toLowerCase());
}
