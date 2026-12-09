/** 内联 SVG 图标集（零外部依赖） */

const PATHS = {
  sparkle: '<path d="M8 1.5l1.6 4.1 4.1 1.6-4.1 1.6L8 12.9 6.4 8.8 2.3 7.2l4.1-1.6z"/><path d="M13 11l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  character: '<circle cx="8" cy="4" r="2.2"/><path d="M4.5 13.5v-3.2c0-1.3 1-2.3 2.3-2.3h2.4c1.3 0 2.3 1 2.3 2.3v3.2"/><path d="M6.2 13.5v-2.8m3.6 2.8v-2.8"/>',
  library: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
  settings: '<circle cx="8" cy="8" r="2.3"/><path d="M8 1.8v1.6m0 9.2v1.6M1.8 8h1.6m9.2 0h1.6M3.6 3.6l1.1 1.1m6.6 6.6l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  check: '<path d="M3.2 8.2l3.1 3.2L13 4.8"/>',
  checkSquare: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2"/><path d="M5 8.2l2 2 4-4.2"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  trash: '<path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.8h5.8l.6-8.8"/>',
  edit: '<path d="M11.3 2.5l2.2 2.2-7.5 7.5-3 .8.8-3z"/>',
  download: '<path d="M8 2.5v7.5m0 0l-3-3m3 3l3-3M2.5 12.5h11"/>',
  layers: '<path d="M8 2L2 5.2 8 8.4l6-3.2z"/><path d="M2 8.4L8 11.6l6-3.2"/><path d="M2 11.4L8 14.6l6-3.2"/>',
  folder: '<path d="M2 4.5c0-.8.7-1.5 1.5-1.5h3l1.4 1.5h4.6c.8 0 1.5.7 1.5 1.5v5.5c0 .8-.7 1.5-1.5 1.5h-9c-.8 0-1.5-.7-1.5-1.5z"/>',
  upload: '<path d="M8 10.5V3m0 0l-3 3m3-3l3 3M2.5 12.5h11"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.3-3.4"/><path d="M13 2.5v2.8h-2.8"/>',
  play: '<path d="M4.5 3l8 5-8 5z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor" stroke="none"/>',
  arrowLeft: '<path d="M10 3.5L5.5 8 10 12.5"/>',
  chevronDown: '<path d="M4 6l4 4 4-4"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M3.5 10.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v.5"/>',
  sliders: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--panel)"/><circle cx="10.5" cy="8" r="1.4" fill="var(--panel)"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--panel)"/>',
  palette: '<path d="M8 2a6 6 0 1 0 0 12h1.2a1.3 1.3 0 0 0 1.3-1.3c0-.4-.1-.7-.4-1a1.2 1.2 0 0 1 .9-2h1A2 2 0 0 0 14 7.7 5.7 5.7 0 0 0 8 2z"/><circle cx="5.2" cy="7.2" r=".8" fill="currentColor" stroke="none"/><circle cx="7.4" cy="4.9" r=".8" fill="currentColor" stroke="none"/><circle cx="10.2" cy="5.6" r=".8" fill="currentColor" stroke="none"/>',
  image: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><circle cx="5.5" cy="6" r="1.1"/><path d="M2.5 11.5l3.2-3.2 2.4 2.4 2-2 3.4 2.8"/>',
  brush: '<path d="M11.8 2.2l2 2-6.5 6.5-2.5.5.5-2.5z"/><path d="M3.2 12.8c.8 0 1.6-.4 2-1.1"/>',
  eraser: '<path d="M9.5 3l3.5 3.5-5.5 5.5H4.2L2.5 10.3z"/><path d="M6.8 5.7l3.5 3.5"/>',
  pipette: '<path d="M12.5 2.5l1 1-1.8 1.8 1 1-1.2 1.2-1-1-4.8 4.8-2.4.7.7-2.4 4.8-4.8-1-1 1.2-1.2 1 1z"/>',
  bucket: '<path d="M3 8.2L8.2 3l4.6 4.6-5.2 5.2a1.2 1.2 0 0 1-1.7 0L3 9.9a1.2 1.2 0 0 1 0-1.7z"/><path d="M13.2 11.2c.8 1.2.8 2.3 0 2.3s-.8-1.1 0-2.3z" fill="currentColor" stroke="none"/>',
  undo: '<path d="M5.5 4.5L2.5 7.5l3 3"/><path d="M3 7.5h6.5a3.5 3.5 0 1 1 0 7H7"/>',
  redo: '<path d="M10.5 4.5l3 3-3 3"/><path d="M13 7.5H6.5a3.5 3.5 0 1 0 0 7H9"/>',
  zoomIn: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4M7 5v4"/>',
  zoomOut: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4"/>',
  crop: '<path d="M4.5 2v9.5H14M2 4.5h9.5V14"/>',
  warn: '<path d="M8 2.2l6 11H2z"/><path d="M8 6.5v3.2"/><circle cx="8" cy="11.4" r=".6" fill="currentColor" stroke="none"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.6"/><circle cx="8" cy="5.2" r=".6" fill="currentColor" stroke="none"/>',
  eye: '<path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/>',
  bone: '<path d="M5.6 10.4l4.8-4.8"/><path d="M10.4 5.6a1.9 1.9 0 1 1 1.5-2.1 1.9 1.9 0 1 1-1.5 2.1z"/><path d="M5.6 10.4a1.9 1.9 0 1 1-1.5 2.1 1.9 1.9 0 1 1 1.5-2.1z"/>',
  pause: '<rect x="4" y="3.5" width="2.8" height="9" rx=".8" fill="currentColor" stroke="none"/><rect x="9.2" y="3.5" width="2.8" height="9" rx=".8" fill="currentColor" stroke="none"/>',
  arrowRight: '<path d="M6 3.5L10.5 8 6 12.5"/>',
  arrowUp: '<path d="M3.5 10L8 5.5 12.5 10"/>',
  eyeOff: '<path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><path d="M3 13L13 3"/>',
  ground: '<path d="M2 12.5h12"/><path d="M8 2.5v7m0 0L5 6.5m3 3l3-3"/>',
  bolt: '<path d="M9.2 1.8L3.6 9h3.9l-.8 5.2L12.4 7H8.5z"/>',
  sound: '<path d="M2.5 6.2v3.6h2.4L8.2 12.6V3.4L4.9 6.2z"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.6 3.8a6 6 0 0 1 0 8.4"/>',
  soundOff: '<path d="M2.5 6.2v3.6h2.4L8.2 12.6V3.4L4.9 6.2z"/><path d="M10.8 6l3.4 4M14.2 6l-3.4 4"/>',
  external: '<path d="M6 3h7v7M13 3L6 10M11 10v3H3V5h3"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1"/>',
  moon: '<path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6z"/>',
  keyboard: '<rect x="1.5" y="4" width="13" height="8.5" rx="1.4"/><path d="M4 6.8h.1M6.6 6.8h.1M9.3 6.8h.1M12 6.8h.1M5 10h6"/>',
  bookmark: '<path d="M4 2.5h8v11l-4-2.8-4 2.8z"/>'
};

/** 创建一个轻量内联 SVG 图标节点 */
export function icon(name, size = 14) {
  const wrap = document.createElement("span");
  wrap.className = "ico";
  wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ""}</svg>`;
  return wrap;
}
