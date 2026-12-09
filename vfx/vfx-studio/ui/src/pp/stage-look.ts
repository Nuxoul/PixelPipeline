/**
 * PixelPipeline: what StageViewport.tsx asks: is it the game view, where does the effect lie then, and paint it.
 *   useStageLook(file, w, h)   null = upstream's own view. rect, turn: for the handles (TransformGizmo.tsx), hidden = the effect isn't there at this moment
 *   advance(frames)            one step of playing → the next frame; plays the sound that begins with it
 *   togglePlay()               播放 / 暂停, the button and the space key
 *   turnBack(…)                where the pointer is for handles that are turned and mirrored
 */
import { useEffect, useRef } from "react";
import { useStudioStore } from "@ui/store/studio-store";
import type { VfxFile } from "@ui/types/studio";
import { playStereoBuffer, stopSound, unlockAudioContext } from "@ui/utils/audio-player";
import { gamePlace, paintEdges, paintGame, STAGE, type Rect, type StageTurn } from "./stage-draw";
import { paintRig, rewind, rigNow, sound, step } from "./stage-rig";
import { useStage } from "./stage-state";

let clock = 0;   // seconds played: the scene moves only then

export interface StageLook { rect: Rect; turn: StageTurn | null; hidden: boolean; paint: (ctx: CanvasRenderingContext2D) => void; key: string }

export function useStageLook(file: VfxFile | null, w: number, h: number): StageLook | null {
  const view = useStage(s => s.view), ref = useStage(s => s.ref), v = useStage(s => s.v);
  const render = useStudioStore(s => s.clipRuntime.render), frame = useStudioStore(s => s.currentFrame), over = useStudioStore(s => s.previewOverride), setCurrentFrame = useStudioStore(s => s.setCurrentFrame);
  const rig = file && render ? rigNow(file, render, frame) : null, want = rig && rig.frame !== frame ? rig.frame : null, asked = useRef<number | null>(null);
  useEffect(() => { if (want !== null && asked.current !== want) { asked.current = want; setCurrentFrame(want); } else if (want === null) asked.current = null; }, [want, setCurrentFrame]);
  if (!file || (view === "plain" && !rig)) return null;
  // (the scene covers the whole stage; it isn't cleared before, so that the edges aren't empty while the ground shakes)
  const grid = Number(file.stage?.gridStep || 0);
  if (rig) return { rect: rig.rect, turn: rig.turn.angle || rig.turn.flip ? rig.turn : null, hidden: rig.i === null, key: `${v}|${rig.tick}`, paint: ctx => { paintRig(ctx, rig, file, render, over, clock); if (grid) paintEdges(ctx, w, h, rig.rect, grid, rig.turn); } };
  const rect = gamePlace(file, w, h), N = render?.frameCount || 20, f = Math.max(0, Math.min(N - 1, frame));
  return { rect, turn: null, hidden: false, key: `${v}|${ref.show}|${ref.height}`, paint: ctx => { paintGame(ctx, file, render, over || render?.frames?.[f] || null, f, w, h, ref, clock); paintEdges(ctx, w, h, rect, grid); } };
}

export function advance(frames: number): number {
  const s = useStudioStore.getState(), own = step(), next = own ?? (s.currentFrame + 1) % frames, baked = s.clipRuntime.baked;
  clock += 1 / (s.clipRuntime.render?.fps || 24);
  s.setCurrentFrame(next);
  const heard = own === null ? null : sound();
  if (heard) { if (heard.length) playStereoBuffer(heard[0], heard[1] || heard[0], s.muted); } else if (next === 0 && baked) playStereoBuffer(baked.wetL, baked.wetR, s.muted);
  return next;
}

export function togglePlay() {
  const s = useStudioStore.getState(), baked = s.clipRuntime.baked;
  unlockAudioContext();
  s.setPlaying(!s.playing);
  if (s.playing) { stopSound(); return; }
  // from the beginning, with its sound; with a character the sound comes when the effect begins
  if (rewind()) return;
  s.setCurrentFrame(0);
  if (baked) playStereoBuffer(baked.wetL, baked.wetR, s.muted);
}

/** client coordinates as if the effect's picture weren't turned: the handles are dragged along its own sides */
export function turnBack(x: number, y: number, box: DOMRect, turn?: StageTurn | null): { x: number; y: number } {
  if (!turn) return { x, y };
  const k = box.width / STAGE, cx = box.left + turn.x * k, cy = box.top + turn.y * k, a = -turn.angle * Math.PI / 180, dx = x - cx, dy = y - cy, rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
  return { x: cx + (turn.flip ? -rx : rx), y: cy + ry };
}
export const turnSvg = (t?: StageTurn | null) => (t ? `translate(${t.x} ${t.y}) rotate(${t.angle}) scale(${t.flip ? -1 : 1} 1) translate(${-t.x} ${-t.y})` : undefined);
