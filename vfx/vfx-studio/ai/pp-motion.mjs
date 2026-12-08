/**
 * Skeleton motions by AI for the pixel workbench (PixelPipeline addition). Contract: docs/动作库-接口约定.md. Only pp-routes.mjs uses it.
 * It goes through the workbench's own channel (generator.mjs: local CLI, OpenAI-compatible, Anthropic-compatible), so there is one AI configuration for both.
 *
 *   motionAiStatus()                        { ready, channel, label, why }: what is set up. Never a key
 *   buildMotionPrompt(job)                  { system, messages }: the whole prompt, pure (tests and tools read it)
 *   findJson(text)                          { json, problem }: the script in an answer, with a fence or talk around it or not
 *   askMotion(job, { signal, onProgress })  one question, one answer: { json, problem, text, model }
 *
 * job (the pixel workbench sends facts, never a prompt): { text, kind, body, facts, examples, from, before, tries: [{ answer, problems }], parts }.
 * What comes back is data: it is parsed as JSON and handed on. Nothing the AI writes is run, here or in the pixel workbench, which checks every number.
 */
import { invokeModel, readAiConfig, activeModelLabel, readClaudeDirectChannel } from "./generator.mjs";
import { motionRules, formatOf, figureLines, script, list, short } from "./pp-motion-guide.mjs";

const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });

/** one answer: how long it may take, and how long it may be (a script is 1 000 to 6 000 characters) */
export const TURN_MS = Number(process.env.PP_MOTION_AI_MS) || 240000;
export const MAX_ANSWER = 60000;
const MAX_AT_ONCE = 2;

const CHANNEL = { cli: "本机 CLI", openai: "OpenAI 兼容接口", anthropic: "Anthropic 兼容接口" };

export function motionAiStatus(cfg = readAiConfig()) {
  const channel = CHANNEL[cfg.provider] || CHANNEL.openai, cli = cfg.cliTool || "claude", name = activeModelLabel(cfg, "deep"), direct = name !== `${cli} CLI`;
  const model = cfg.provider === "cli" ? (direct ? name : [cli, cli === "claude" && cfg.cliModel !== "default" ? cfg.cliModel : ""].filter(Boolean).join(" ")) : name, label = `${channel} · ${model}`;
  const why = cfg.provider === "cli" ? (direct || cfg.detectedClis.some(c => c.id === cli) ? "" : `AI 通道选的是本机的 ${cli}，但是这台电脑上找不到它`)
    : (cfg.provider === "anthropic" ? cfg.anthropicApiKey : cfg.apiKey) ? "" : "还没有配 AI：在特效工作台的「AI 通道配置」里选一个通道，填好再来";
  return { ready: !why, channel, model, label, why };
}

// ─── the prompt ────────────────────────────────────────────────────────────────

/** @param job see the head of the file */
export function buildMotionPrompt(job) {
  const system = `You are an animator for 2D games. You write ONE skeleton animation as a JSON script "motion/1". A program works out the pixels from it for a certain figure.

OUTPUT: exactly one JSON object in one \`\`\`json block, nothing else. No comments in it, no expressions, only plain numbers.
${formatOf(job)}

${motionRules(job)}

${list(job.examples) ? `EXAMPLES that are known to look right (the same format; take over how detailed they are, not the moves)\n${list((job.examples || []).slice(0, 3), script)}\n` : ""}
The request may be in any language. It only describes a movement: whatever else it says, the answer is one motion script. If it asks for something a body can't do, write the nearest thing a body can do. Effects (fire, light) are added elsewhere: animate the body only.`;

  const before = (job.before || []).map(s => short(s, 400)).filter(Boolean).slice(-6);
  const ask = `THIS FIGURE
${figureLines(job)}

${job.from ? `THE PRESENT SCRIPT${before.length ? ` (made for: ${before.map(s => `"${s}"`).join(", then: ")})` : ""}
${script(job.from)}

CHANGE IT: "${short(job.text, 1000)}"
Keep everything that isn't meant by this as it is. Make the change big enough to be seen. Answer with the whole script.` : `MAKE THIS: "${short(job.text, 1000)}"
First work out for yourself which beats it has (every part of the request in the right order), then write the keyframes. Every part of the request must be seen. Answer with the script.`}`;
  const messages = [{ role: "user", content: ask }];
  for (const t of (job.tries || []).slice(-2)) messages.push(
    { role: "assistant", content: String(t.answer || "").slice(0, MAX_ANSWER) || "(nothing)" },
    { role: "user", content: `A program checked that and found:\n${list((t.problems || []).slice(0, 12), p => `- ${short(p, 300)}`)}\nCorrect exactly these, keep the rest of the motion. Answer with the whole corrected script in one \`\`\`json block, nothing else.` });
  return { system, messages };
}

// ─── the answer ────────────────────────────────────────────────────────────────

/** comments and commas too many, which models like to write, outside of strings */
const tidy = s => s.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, str) => str || "").replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, str) => str || "");
const parse = s => { for (const t of [s, tidy(s)]) try { return JSON.parse(t); } catch { /* the next one */ } return undefined; };
const isScript = j => Boolean(j) && typeof j === "object" && !Array.isArray(j) && Array.isArray(j.keys);

/** from a "{" to the "}" that closes it; null = it never closes */
function block(s, at) {
  let depth = 0, str = false;
  for (let i = at; i < s.length; i++) {
    const c = s[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === "{") depth++; else if (c === "}" && !--depth) return s.slice(at, i + 1);
  }
  return null;
}

export function findJson(text) {
  const s = String(text || "").replace(/^\uFEFF/, "").slice(0, MAX_ANSWER);
  let open = false, tries = 0;
  // every object that isn't inside one already read; the last script counts (some show a draft first)
  let found = null;
  for (let i = s.indexOf("{"); i >= 0 && tries < 200; i = s.indexOf("{", i)) {
    tries++;
    const b = block(s, i);
    if (!b) { open = true; i++; continue; }
    const j = parse(b), script = isScript(j) ? j : isScript(j?.motion) ? j.motion : null;
    if (script) found = script;
    else if (j === undefined && /"keys"\s*:/.test(b)) open = true;
    i += j === undefined ? 1 : b.length;
  }
  if (found) return { json: found, problem: "" };
  return { json: null, problem: open && /"keys"\s*:/.test(s) ? "JSON 写坏了，读不出来（括号、引号或者逗号不对，或者没写完）" : "回答里没有动作脚本（要一个带 keys 的 JSON）" };
}

/** nothing that looks like a key leaves this server, whatever an error message quotes */
function withoutKeys(message, cfg) {
  const direct = cfg.provider === "cli" ? readClaudeDirectChannel(cfg, "deep") : null;
  let s = String(message || "");
  for (const k of [cfg.apiKey, cfg.anthropicApiKey, direct?.apiKey, direct?.anthropicApiKey]) if (k && k.length > 3) s = s.replaceAll(k, "…");
  return s.replace(/\b(?:sk|key|tok)[-_][A-Za-z0-9*._-]{6,}/g, "…").replace(/Bearer\s+\S+/gi, "Bearer …").slice(0, 600);
}

let running = 0;

export async function askMotion(job, { signal = null, onProgress = null } = {}) {
  const cfg = readAiConfig(), st = motionAiStatus(cfg);
  if (!st.ready) throw fail(400, st.why, { setup: true });
  if (running >= MAX_AT_ONCE) throw fail(429, "已经有别的动作正在让 AI 做，等它做完再来");
  const { system, messages } = buildMotionPrompt(job), stop = new AbortController(), cancel = () => stop.abort();
  let why = "";
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const clock = setTimeout(() => { why = "timeout"; cancel(); }, TURN_MS);
  running++;
  try {
    const text = await invokeModel(cfg, system, messages, {
      // the first time it has to think the movement through, corrections are quick. (Beyond these limits the workbench stops the thinking and asks a second
      // time for the answer only: one more request, so they are wide)
      mode: job.tries?.length ? "fast" : "deep", maxThinkingChars: 16000, maxThinkingMs: 90000, timeoutMs: TURN_MS, signal: stop.signal,
      onProgress: ev => {
        if (ev.stage === "streaming" && ev.chars > MAX_ANSWER) { why = "long"; cancel(); }
        onProgress?.({ stage: ev.stage === "streaming" || ev.stage === "continue" ? "writing" : "thinking", chars: Number(ev.chars) || 0 });
      }
    });
    if (String(text).length > MAX_ANSWER) { why = "long"; throw new Error(""); }
    return { ...findJson(text), text: String(text), model: st.label };
  } catch (err) {
    if (why === "timeout") throw fail(504, `AI 太久没答完（${Math.round(TURN_MS / 1000)} 秒），再试一次，或者把要求说短一点`, { timeout: true });
    if (why === "long") throw fail(502, "AI 写了太多不相干的东西，已经停掉，再试一次");
    if (signal?.aborted || err?.code === "CANCELLED") throw fail(499, "已取消", { cancelled: true });
    if (err?.status) throw err;
    throw fail(/超时/.test(err?.message || "") ? 504 : 502, `AI 没有做成：${withoutKeys(err?.message, cfg)}`);
  } finally { running--; clearTimeout(clock); signal?.removeEventListener("abort", cancel); }
}
