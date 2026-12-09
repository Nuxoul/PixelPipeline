/**
 * PixelPipeline: how many requests one generation really sent. Each one is paid by him, and one click is several of them (a plan, every part, what has to be written again).
 *   counted(fn, tell)   runs fn; tell(n) whenever a request goes out
 *   asked()             called right before a request, in generator.mjs (the three places where one is sent)
 */
import { AsyncLocalStorage } from "node:async_hooks";

const here = new AsyncLocalStorage();
export const counted = (fn, tell) => here.run({ n: 0, tell }, fn);
export function asked() { const c = here.getStore(); if (c) { c.n++; try { c.tell?.(c.n); } catch { /* nobody listens any more */ } } }
