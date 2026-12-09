import type { VfxNode, VfxWire, WorkspaceMode } from "@ui/types/studio";

export const NODE_CARD_WIDTH: number;
export const COL_GAP_X: number;
export const COL_STRIDE_X: number;
export const ROW_GAP_Y: number;
export const LAYOUT_ORIGIN_X: number;
export const LAYOUT_ORIGIN_Y: number;
export const MAX_COLUMN_HEIGHT: number;

export function getNodeCategoryIndex(type: string): number;
export function estimateNodeHeight(node: Partial<VfxNode>, wires?: VfxWire[]): number;
export function computeDenseAutoLayout(
  nodes: VfxNode[],
  wires?: VfxWire[],
  opts?: { workspaceMode?: WorkspaceMode }
): {
  positions: Map<string, { x: number; y: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};
export function findSmartNodePosition(
  existingNodes: VfxNode[],
  wires?: VfxWire[],
  kind?: string,
  opts?: { workspaceMode?: WorkspaceMode; preferredX?: number | null; preferredY?: number | null }
): { x: number; y: number };
