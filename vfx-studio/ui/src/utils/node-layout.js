/**
 * Categorized Dense Graph Auto-Layout & Collision-Free Smart Node Placement Engine.
 * Zero external dependencies; shared between React Studio store and automated tests.
 */
import { MC_NODE_TYPES } from "../../../sdk/core/categories.js";

export const NODE_CARD_WIDTH = 196;
export const COL_GAP_X = 30;
export const COL_STRIDE_X = NODE_CARD_WIDTH + COL_GAP_X; // 226px
export const ROW_GAP_Y = 16;
export const LAYOUT_ORIGIN_X = 36;
export const LAYOUT_ORIGIN_Y = 36;
export const MAX_COLUMN_HEIGHT = 700;

/**
 * Semantic left-to-right dataflow category buckets:
 * 0: Palettes -> 1: Elements -> 2: Brushes / Traits / Shaders -> 3: Bodies / Composites / Forms -> 4: PostFX
 */
export function getNodeCategoryIndex(type) {
  if (type === "palette") return 0;
  if (type === "element") return 1;
  if (type === "texture" || type === "trait" || type === "mc_shader") return 2;
  if (type === "mc_postfx") return 4;
  return 3;
}

export function estimateNodeHeight(node, wires = []) {
  const baseH = node?.type === "palette" || node?.type === "element" || node?.type === "trait"
    ? 104
    : 112;
  let extra = 0;
  if (node?.id && Array.isArray(wires) && wires.length) {
    let incoming = 0;
    for (let i = 0; i < wires.length; i++) {
      if (wires[i].to === node.id) incoming++;
    }
    if (incoming > 0) {
      const pillRows = Math.ceil(incoming / 2);
      extra += 10 + pillRows * 22;
    }
  }
  if (node?.type === "composite" && Array.isArray(node?.data?.children) && node.data.children.length) {
    extra += 20;
  }
  return baseH + extra;
}

function filterLayoutNodes(nodes, workspaceMode = "2d") {
  const list = Array.isArray(nodes) ? nodes : [];
  if (workspaceMode === "2d") {
    return list.filter(n => !MC_NODE_TYPES.has(n.type));
  }
  return list;
}

function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh, pad = 12) {
  return (
    ax < bx + bw + pad &&
    ax + aw + pad > bx &&
    ay < by + bh + pad &&
    ay + ah + pad > by
  );
}

/**
 * Categorized dense auto-layout:
 * - Packs nodes left-to-right by semantic category
 * - Collapses empty categories (zero wasted blank columns)
 * - Uses dynamic card heights & tight gaps (ROW_GAP_Y = 16px, COL_GAP_X = 30px)
 * - Orders within each category by connected neighbor Y to reduce wire crossings
 */
export function computeDenseAutoLayout(nodes, wires = [], { workspaceMode = "2d" } = {}) {
  const visible = filterLayoutNodes(nodes, workspaceMode);
  const positions = new Map();
  if (!visible.length) {
    return { positions, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  }

  const buckets = new Map();
  for (let c = 0; c <= 4; c++) buckets.set(c, []);
  for (const n of visible) {
    const cat = getNodeCategoryIndex(n.type);
    buckets.get(cat).push(n);
  }

  // Track placed Y for upstream/downstream neighbor affinity sorting
  const placedY = new Map();
  const incomingByTo = new Map();
  const outgoingByFrom = new Map();
  for (const w of wires || []) {
    if (!incomingByTo.has(w.to)) incomingByTo.set(w.to, []);
    incomingByTo.get(w.to).push(w.from);
    if (!outgoingByFrom.has(w.from)) outgoingByFrom.set(w.from, []);
    outgoingByFrom.get(w.from).push(w.to);
  }

  let curX = LAYOUT_ORIGIN_X;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (let c = 0; c <= 4; c++) {
    const group = buckets.get(c);
    if (!group || !group.length) continue;

    // Stable sort: connected upstream average Y first (reduces crossings), then current Y, then id
    group.sort((a, b) => {
      const avgParentY = node => {
        const parents = incomingByTo.get(node.id) || [];
        const ys = parents.map(pid => placedY.get(pid)).filter(v => typeof v === "number");
        if (!ys.length) return null;
        return ys.reduce((s, v) => s + v, 0) / ys.length;
      };
      const ay = avgParentY(a);
      const by = avgParentY(b);
      if (ay !== null && by !== null && Math.abs(ay - by) > 1) return ay - by;
      if (ay !== null && by === null) return -1;
      if (ay === null && by !== null) return 1;
      if ((a.y ?? 0) !== (b.y ?? 0)) return (a.y ?? 0) - (b.y ?? 0);
      return String(a.id).localeCompare(String(b.id));
    });

    let curY = LAYOUT_ORIGIN_Y;
    let colCount = 0;
    for (const n of group) {
      const h = estimateNodeHeight(n, wires);
      if (colCount > 0 && curY + h > LAYOUT_ORIGIN_Y + MAX_COLUMN_HEIGHT) {
        curX += COL_STRIDE_X;
        curY = LAYOUT_ORIGIN_Y;
        colCount = 0;
      }
      const x = Math.round(curX);
      const y = Math.round(curY);
      positions.set(n.id, { x, y });
      placedY.set(n.id, y + h * 0.5);

      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x + NODE_CARD_WIDTH > maxX) maxX = x + NODE_CARD_WIDTH;
      if (y + h > maxY) maxY = y + h;

      curY += h + ROW_GAP_Y;
      colCount++;
    }
    curX += COL_STRIDE_X;
  }

  return {
    positions,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0
    }
  };
}

/**
 * Find the cleanest, non-overlapping semantic canvas position for a newly spawned / AI-generated node.
 */
export function findSmartNodePosition(existingNodes, wires = [], kind = "body", { workspaceMode = "2d", preferredX = null, preferredY = null } = {}) {
  const visible = filterLayoutNodes(existingNodes, workspaceMode);
  const newH = estimateNodeHeight({ type: kind, data: {} }, []);

  // Build existing rects once
  const rects = visible.map(n => ({
    x: Number(n.x ?? 0),
    y: Number(n.y ?? 0),
    w: NODE_CARD_WIDTH,
    h: estimateNodeHeight(n, wires),
    cat: getNodeCategoryIndex(n.type)
  }));

  const isFree = (cx, cy) => {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (rectsOverlap(cx, cy, NODE_CARD_WIDTH, newH, r.x, r.y, r.w, r.h, 12)) {
        return false;
      }
    }
    return true;
  };

  // If caller provided an explicit hint (e.g., duplicate near original), check near it first
  if (Number.isFinite(preferredX) && Number.isFinite(preferredY)) {
    const px = Math.round(preferredX);
    const py = Math.round(preferredY);
    if (isFree(px, py)) return { x: px, y: py };
    for (let step = 1; step <= 8; step++) {
      const candDown = py + step * (newH + ROW_GAP_Y);
      if (isFree(px, candDown)) return { x: px, y: candDown };
      const candRight = px + step * COL_STRIDE_X;
      if (isFree(candRight, py)) return { x: candRight, y: py };
    }
  }

  if (!rects.length) {
    return { x: LAYOUT_ORIGIN_X, y: LAYOUT_ORIGIN_Y };
  }

  const targetCat = getNodeCategoryIndex(kind);
  const sameCat = rects.filter(r => r.cat === targetCat);
  const leftCats = rects.filter(r => r.cat < targetCat);
  const rightCats = rects.filter(r => r.cat > targetCat);

  let baseX;
  if (sameCat.length) {
    // Align with the rightmost existing sub-column of this category
    baseX = Math.max(...sameCat.map(r => r.x));
  } else if (leftCats.length) {
    const maxLeftRight = Math.max(...leftCats.map(r => r.x + r.w));
    baseX = Math.round(maxLeftRight + COL_GAP_X);
  } else if (rightCats.length) {
    const minRightX = Math.min(...rightCats.map(r => r.x));
    baseX = Math.max(LAYOUT_ORIGIN_X, Math.round(minRightX - COL_STRIDE_X));
  } else {
    baseX = LAYOUT_ORIGIN_X;
  }

  const minTopY = Math.min(LAYOUT_ORIGIN_Y, ...rects.map(r => r.y));
  const startY = Math.max(LAYOUT_ORIGIN_Y, Math.round(minTopY));

  // Try baseX first, then overflow sub-columns to the right
  for (let colOffset = 0; colOffset < 10; colOffset++) {
    const candX = Math.round(baseX + colOffset * COL_STRIDE_X);
    // Collect candidate Y positions: startY + bottom edge of every node horizontally near candX
    const nearYSet = new Set([startY]);
    for (const r of rects) {
      if (candX < r.x + r.w + 14 && candX + NODE_CARD_WIDTH + 14 > r.x) {
        nearYSet.add(Math.round(r.y + r.h + ROW_GAP_Y));
      }
    }
    const candYs = [...nearYSet].filter(y => y >= LAYOUT_ORIGIN_Y).sort((a, b) => a - b);
    for (const candY of candYs) {
      if (candY + newH > startY + MAX_COLUMN_HEIGHT && candY > startY) continue;
      if (isFree(candX, candY)) {
        return { x: candX, y: candY };
      }
    }
  }

  // Guaranteed fallback right of all nodes
  const rightmost = Math.max(...rects.map(r => r.x + r.w));
  return { x: Math.round(rightmost + COL_GAP_X), y: startY };
}
