/**
 * PixelPipeline: what went wrong with the AI, in plain words. Sites answer in every language and form, the checks speak to the AI in English: here it is one sentence for him.
 *   plainWhy(message)   → { text, todo: "settings" | "responses" | "", raw }   todo: what helps
 *   lookWords(message)  → what the checks of the picture found, "" = something else
 */
import i18n from "@ui/i18n";
import { tx } from "./texts-export";

export interface Why { text: string; todo: "" | "settings" | "responses"; raw: string }

const LOOKS: Array<[string, RegExp]> = [
  ["big", /too big next to/i], ["empty", /is empty in \d+ of|dead time/i], ["dark", /darkest step|muddy dark/i], ["lone", /lone single pixels/i], ["still", /barely animates/i], ["place", /SPATIAL_MISMATCH|clipped at the edge/], ["card", /REFERENCE_DRIFT/], ["banned", /is forbidden|not allowed|may only import/i],
  ["sound", /audioFx|silen(t|ce)|\baudio\b/i], ["slow", /timed? ?out|too (slow|long)|没画完|took longer/i], ["few", /too few (lit|visible)|too tiny|sparse|visible in only|missed contracted|almost (empty|nothing)|drew nothing|no (lit|visible) pixels|lit pixels|few pixels/i], ["craft", /CRAFT|lacks bright|dark ?rim|banding|flat|blown|色阶|暗边|死白/i]
];
export function lookWords(message: string): string {
  const m = String(message || ""), hit = LOOKS.filter(([, re]) => re.test(m)).slice(0, 3).map(([k]) => tx(`why.look.${k}`));
  return hit.length ? hit.join(i18n.language.startsWith("zh") ? "，" : ", ") : "";
}

export function plainWhy(message: unknown): Why {
  const raw = String((message as any)?.message || message || "").trim(), is = (re: RegExp) => re.test(raw), w = (key: string, todo: Why["todo"] = "", vars?: Record<string, unknown>): Why => ({ text: tx(`why.${key}`, vars), todo, raw });
  if (is(/^已取消生成|AbortError|aborted/i)) return w("cancelled");
  // the checks: the last thing that was wrong
  if (is(/Static safety check failed|安全检查失败/)) return w("notAllowed");
  if (is(/Sandbox render test failed|REFERENCE_DRIFT|SPATIAL_MISMATCH/)) return w("looks", "", { what: lookWords(raw) || tx("why.look.broken") });
  if (is(/Patch apply failed/)) return w("patch");
  if (is(/JSON parse\/schema error/)) return w("json");
  // sites
  if (is(/仅支持编程客户端|只支持编程客户端|第三方.*客户端.*不支持|only (available|supported|allowed).*(codex|claude code)|coding (agents?|clients?) only/i)) return w("coding", "settings");
  if (is(/未配置.*API Key/i)) return w("noKey", "settings");
  if (is(/not supported on the chat completions|not a chat model|unsupported.*(chat|endpoint)|does not support chat|不支持.*(对话|chat)/i) && !is(/\/responses\b/i)) return w("notChat", "settings");
  if (is(/\/responses\b|responses\s*api/i) && is(/HTTP 4\d\d|接口类型/)) return w("responses", "responses");
  if (is(/余额不足|HTTP 402|insufficient[_ ](quota|balance)|quota exceeded|exceeded your current quota/i)) return w("money", "settings");
  if (is(/HTTP 401|unauthori|invalid.*key|incorrect api key|无效.*(令牌|密钥|key)/i)) return w("key", "settings");
  if (is(/HTTP 403/)) return w("forbidden", "settings");
  if (is(/HTTP 404|model.*(not found|does not exist)/i)) return w("notFound", "settings");
  if (is(/HTTP 429|rate.?limit|too many requests/i)) return w("busy");
  if (is(/HTTP 5\d\d/)) return w("theirs", "", { code: /HTTP (5\d\d)/.exec(raw)?.[1] });
  const cli = /\b(claude|codex|gemini)\b/i.exec(raw)?.[1];
  if (cli && is(/未在本机检测到|ENOENT|not found|启动.*失败/i)) return w("noCli", "settings", { cli });
  if (cli && is(/退出码|exit code|login|登录|鉴权/i)) return w("cliFailed", "settings", { cli });
  if (is(/ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|fetch failed|Failed to fetch|NetworkError|连接中断|certificate/i)) return w("offline", "settings");
  if (is(/超时|timeout|timed out/i)) return w("slow");
  if (is(/HTTP 400|参数被拒绝/)) return w("bad", "settings");
  if (is(/TRUNCATED|截断|REASONING_EXHAUSTED|token limit/i)) return w("cut");
  if (is(/提前结束|ended early/i)) return w("ended");
  return { text: raw || tx("failed"), todo: "", raw: "" };
}
