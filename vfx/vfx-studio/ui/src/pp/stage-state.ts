/**
 * PixelPipeline: what the stage remembers outside of a file.
 *   useStage       view: "game" = the scene with somebody in it, "plain" = upstream's view (transparent, as big as it fits); ref: the reference figure; more: the second row of
 *                  settings; v: counts up when the picture is another one although the frame isn't (the character walks on); trouble: why an effect can't be drawn
 *   hold()/letGo() while something is dragged (a handle on the stage, a bar of the timeline) playing waits, and after that until the new picture is there
 */
import { create } from "zustand";

const VIEW_LS = "pp.stageView", REF_LS = "pp.refFigure.v1";
export const REF_MIN = 16, REF_MAX = 160, REF_DEFAULT = 54;
export interface RefFigure { show: boolean; height: number }
export interface StageTrouble { key: string; text: string }

export const clampHeight = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(REF_MIN, Math.min(REF_MAX, n)) : REF_DEFAULT; };
const read = (key: string): any => { try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* only for now */ } };

interface StageState {
  v: number;
  view: "game" | "plain";
  more: boolean;
  ref: RefFigure;
  trouble: StageTrouble | null;
  bump: () => void;
  setView: (view: "game" | "plain") => void;
  setMore: (more: boolean) => void;
  setRef: (ref: Partial<RefFigure>) => void;
  setTrouble: (t: StageTrouble | null) => void;
}

const seen = read(VIEW_LS), ref = read(REF_LS);
export const useStage = create<StageState>((set, get) => ({
  v: 0,
  view: seen.view === "plain" ? "plain" : "game",
  more: typeof seen.more === "boolean" ? seen.more : window.innerHeight >= 860,
  ref: { show: ref.show !== false, height: clampHeight(ref.height ?? REF_DEFAULT) },
  trouble: null,
  bump: () => set(s => ({ v: s.v + 1 })),
  setView: view => { set({ view }); write(VIEW_LS, { ...read(VIEW_LS), view }); },
  setMore: more => { set({ more }); write(VIEW_LS, { ...read(VIEW_LS), more }); },
  setRef: patch => { const next = { ...get().ref, ...patch }; next.height = clampHeight(next.height); set({ ref: next }); write(REF_LS, next); },
  setTrouble: trouble => { if (trouble?.text !== get().trouble?.text || trouble?.key !== get().trouble?.key) set({ trouble }); }
}));

let held = false, waiting: { version: number; until: number } | null = null;
export const hold = () => { held = true; };
export const isHeld = () => held;
export const letGo = (version: number) => { held = false; waiting = { version, until: performance.now() + 4000 }; };
/** version = of the picture that is there now */
export function holding(version: number): boolean {
  if (held) return true;
  if (waiting && (waiting.version !== version || performance.now() > waiting.until)) waiting = null;
  return Boolean(waiting);
}
