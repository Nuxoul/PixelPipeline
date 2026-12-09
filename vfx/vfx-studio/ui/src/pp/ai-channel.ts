/**
 * PixelPipeline: which AI is in use (never a key), and how many requests a generation will take.
 *   channelOf(config)         → { ready, text (for the button at the top), what (which model, where) }
 *   costOf({ kind, edit, sketch }) → { n: "3～5", most, about }   the numbers come from ai/generator.mjs: three tries for everything that is checked
 */
import { tx } from "./texts-export";

/** to the AI settings, not just to the settings */
let wanted = false;
export function openAiSettings(go: (s: "settings") => void) { wanted = true; go("settings"); }
export const cameForAi = () => { const w = wanted || new URLSearchParams(location.search).has("pp-ai"); wanted = false; return w; };

const host = (u: string) => { try { return new URL(u).host; } catch { return u || ""; } };

export function channelOf(c: any): { ready: boolean; text: string; what: string } {
  if (!c) return { ready: false, text: tx("chipNone"), what: tx("nowNone") };
  if (c.provider === "cli") {
    const cli = c.cliTool || "claude", hit = (c.detectedClis || []).find((x: any) => x.id === cli), direct = cli === "claude" ? c.claudeDirect : null;
    if (!hit && !direct) return { ready: false, text: tx("chipCliNone", { cli }), what: tx("why.noCli", { cli }) };
    return { ready: true, text: `AI · ${cli}`, what: direct?.label ? `${cli} · ${direct.label}${direct.endpoint ? ` · ${host(direct.endpoint)}` : ""}` : `${cli}${cli === "claude" && c.cliModel !== "default" ? ` ${c.cliModel || ""}` : ""}` };
  }
  const ant = c.provider === "anthropic", key = ant ? c.hasAnthropicApiKey : c.hasApiKey, model = ant ? c.anthropicModel : c.model, short = String(model || "").split("/").pop()!.slice(0, 22);
  if (!key) return { ready: false, text: tx("chipNoKey"), what: tx("why.noKey") };
  return { ready: true, text: `AI · ${short || (ant ? "Anthropic" : "OpenAI")}`, what: `${model} · ${host(ant ? c.anthropicBaseUrl : c.baseUrl)}${!ant && c.openaiApi === "responses" ? " · Responses" : ""}` };
}

export function costOf({ kind, edit = false, sketch = false }: { kind: string; edit?: boolean; sketch?: boolean }): { n: string; most: number; about: string } {
  if (edit) return { n: "1～2", most: 4, about: tx("costEdit") };
  // a plan, then every part (2 to 4) with three tries; all of them failed: one more of three as a whole
  if (kind === "body" && !sketch) return { n: "3～5", most: 16, about: tx("costPlan") };
  return { n: "1", most: 3, about: tx("costOne") };
}
