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

const KINDS = { move: "a way of moving (walking, running …), looping", attack: "an attack", idle: "standing around, looping", death: "dying: ends lying or sitting on the ground and stays there", other: "something else (getting hit, jumping, blocking, cheering …)" };

const HUMAN = `THE FIGURE
A 2D side view puppet that faces RIGHT (forward = right). "near" is the side of the body turned to the viewer, "far" the other one. A weapon is in the NEAR hand.
Lengths are multiples of L = this figure's hip height above the ground, so the same script fits every figure. Angles are degrees.

WHAT A KEYFRAME CAN SAY. What it doesn't say is carried on from the keyframe before; the first one starts from standing as drawn. Between keyframes every number is mixed as a number.
- f: the frame, counted from 1. ease: the way INTO this keyframe: "linear", "in" (starts slow, arrives fast: strikes, falling), "out" (starts fast, arrives soft: winding up, settling), "inout" (default), "hold" (stays as before, then jumps).
- hips: [x, y]: the hips, seen from where they are when standing: +x forward, +y up. Crouching is y -0.2 to -0.4, kneeling -0.6, sitting on the ground -0.85.
- lean: upper body, + forward, - back (-30 to 60). twist: the shoulders turned, + = the near shoulder comes forward (-40 to 40). head: + looks down, - up (-30 to 30).
- near / far: { "arm": [a, b] }. a = where the upper arm points, in the world, whatever the body leans: 0 hangs down, 90 straight forward, 180 straight up, -60 behind the back. b = bend of the elbow, 0 straight to 150; the forearm only bends forward / up from the upper arm: a 0, b 90 = forearm level in front of the belly; a 90, b 90 = forearm pointing up; a 180, b 90 = hand behind the head. So the forearm points to a + b. "arm": "rest" = as drawn, "hip" = hand on the hip, "knee" = hand on the knee. For the far arm "arm": "near" = this hand goes to the other hand (both hands on the weapon).
- near / far: { "foot": [x, y], "pitch": p }. x = forward from the point on the ground under the STANDING hips, y = height above the ground. y 0 = it stands there and never slides; another x at y 0 in a later keyframe becomes a step. "foot": "rest" = as drawn. p: + toes up, - heel up; leave it out, then it is chosen well. A kick to the front: pitch 60 to 80.
- weapon: where the weapon points, in the world: 0 forward, 90 down, -90 up, 180 or -180 back. From -170 to 40 it goes over the top and forward, from 170 to 40 past the ground. "auto" = it is just carried. With a weapon in the hand give it in every keyframe of a strike. It is kept out of the ground by itself, and when the figure lies it lies flat by itself: don't give it while falling and lying.
- turn: the whole figure turned round its hips: -90 = on its back, 90 = on its face, from 0 to -360 = a backflip, to 360 = a forward roll or flip. At a whole turn it is upright again and the count starts again from 0. While turned (turn not 0) arms are meant as if the body stood upright, and feet are measured from the hips: foot [0, 0] = leg straight, [0.15, 0.5] = leg pulled up.
- lie: true = lies flat, its whole length on the ground (with turn -90 or 90).
- air: true = may be off the ground, only for this keyframe and the frames next to it: say it in every keyframe in the air. Everywhere else the figure is put on the ground.
Knees are never given: they follow from hips and foot. Hair, capes and skirts move by themselves.
Beside "keys", only for loops: "mirror": true = you write only the first half (frames 1 to frames/2), the second half is the same with near and far exchanged: use it for walking and running. "step": how many L it travels in one round (walking 1.4 to 2, running 2.5).

THE BODY'S RULES
- The hips are at [hips.x, 1 + hips.y]. A foot can be at most 0.98 L away from them, so a wide stance needs lower hips: feet 1 L apart on the ground: y -0.16; 1.4 L apart: y -0.3.
- At least one foot stands, and the hips stay over or between the feet that stand, unless it falls or jumps. Kicking: the other foot "rest" or under the hips, lean the other way.
- A jump: crouch (y -0.25 to -0.35, feet standing), push off (one keyframe stretched out, feet still "rest" on the ground, hips y 0.05, heels up, arms swinging up), 2 to 5 keyframes with air: true (hips y and both feet y go up together: hips y 0.5 and straight legs = feet y 0.5; legs pulled up = feet y 0.9), land with bent knees (y -0.3), come up again.
- A flip needs a jump: hips as high as THIS FIGURE needs it while it is upside down (see there), legs pulled up, turn going on evenly ("linear") over 4 to 6 frames, and it lands at the whole turn.`;

const CRAFT = `WHAT MAKES IT LOOK GOOD (small pixel art, 30 to 120 pixels high, few frames)
- Big, clear shapes. Every key pose must be readable as a silhouette: push the poses further than feels natural. Differences under 8 degrees or 0.05 L can't be seen.
- Strikes: 1. wind up the other way (2 to 4 frames, ease "out", hips back and down or body leaning back), 2. strike in 1 or 2 frames, ease "in", hips and shoulders go first, 3. stay in the hit pose 1 to 3 frames (the same numbers, or a little further), 4. follow through and come back softly. "hit" names the frame(s) where it lands. Several strikes: each has its own short wind-up out of the end of the last one, its own hit, and another direction.
- Weight: the hips move in everything. They go down before they go up, and forward into the strike.
- Arms balance: when one arm or leg goes forward, the other arm goes back. Never the same pose for near and far arm.
- Trembling, shivering, electric shocks: fast, a keyframe every 1 to 2 frames, alternating sides, each a little different.
- Drunk, dizzy, exhausted, staggering: the opposite, slow and heavy. The whole body tips over for 3 to 4 frames (lean 25 to 40, hips 0.2 to 0.3 L that way, head and arms hang after it), a late step catches it, then it tips the other way (lean -20 to -30). Two or three such swings in 12 to 18 frames at 8 to 10 fps, not mirrored, steps of different lengths.
- Every gesture (waving, beckoning, laughing) goes at least twice to and fro, with 40 degrees or more between the two ends.
- Not looping: the first keyframe is { "f": 1 } (as drawn), the last one is standing as drawn again: "hips": [0, 0], "lean": 0, "twist": 0, "head": 0, arms and feet "rest", "weapon": "auto". Dying: the last one lies or sits on the ground instead and stays there 2 or 3 frames. Looping: the last frame flows into frame 1 by itself, do not write frame 1 again at the end.
- The figure stays in its place, the game moves it: hips x within -0.6 to 0.8 (lying: up to 1.2).
- At most 24 frames. Usual: one strike 9 to 13 at 12 to 14 fps, several beats 16 to 24 at 12 to 15; walk or run 6 to 10 at 10 to 14; standing 6 to 12 at 5 to 8; dying 8 to 16 at 10 to 12.
- 5 to 16 keyframes. Write the ones that matter, the frames between are worked out.`;

const list = (a, f = x => x) => (Array.isArray(a) ? a : []).map(f).join("\n");
const short = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** a script the way people write it: one line for each keyframe */
const script = m => { const { keys, ...head } = m; return `${JSON.stringify(head).slice(0, -1)},"keys":[\n${list(keys, k => `  ${JSON.stringify(k)}`).replace(/\n/g, ",\n")}\n]}`; };

function otherBody(job) {
  return `THE FIGURE
A 2D side view puppet that faces RIGHT (forward = right): ${short(job.facts?.bodyName, 40) || job.body}. Lengths are multiples of L = 0.4 of its height, angles are degrees.

WHAT A KEYFRAME CAN SAY (leave out what does not change: it is carried over from the keyframe before)
- f: the frame, counted from 1. ease: how it gets here from the keyframe before: "linear", "in", "out", "inout" (default), "hold".
- hips: [x, y]: the root part, seen from where it is when standing: +x forward, +y up.
- parts: { "<part id>": degrees }: that part turned from how it is drawn, against the part it hangs on; + = clockwise on the screen (a part that points forward goes down, one that hangs down swings back). Only these ids:
${list(job.parts, p => `  ${short(p.id, 40)}: ${short(p.name, 40)}${p.parent ? `, hangs on ${short(p.parent, 40)}` : ", the root"}`)}
- size: { "<part id>": [w, h] }: wider / higher by that share of its size, -0.5 to 1 (soft bodies: squash and stretch).
- turn: the whole figure turned (90 = onto its nose, 180 = on its back). air: true = may be off the ground; without it the lowest point is always on the ground.`;
}

/** @param job see the head of the file */
export function buildMotionPrompt(job) {
  const human = (job.body || "human") === "human", kind = KINDS[job.kind] ? job.kind : "other";
  const system = `You are an animator for 2D games. You write ONE skeleton animation as a JSON script "motion/1". A program works out the pixels from it for a certain figure.

OUTPUT: exactly one JSON object in one \`\`\`json block, nothing else. No comments in it, no expressions, only plain numbers.
{
  "format": "motion/1", "id": "lower_case_english", "name": "名字（中文，2 到 8 个字）", "body": ${JSON.stringify(job.body || "human")}, "kind": ${JSON.stringify(kind)},
  "about": "一句话说明（中文）", "needs": null | "weapon" | "bare", "frames": 12, "fps": 12, "loop": false, "hit": [7],   (loops may have "mirror" and "step" here)
  "keys": [ { "f": 1, … }, … ]
}
"kind" here: ${KINDS[kind]}. "needs": "weapon" when it makes no sense without one in the hand, "bare" when it makes no sense with one. "hit": [] when nothing hits.

${human ? HUMAN : otherBody(job)}

${CRAFT}

${list(job.examples) ? `EXAMPLES that are known to look right (the same format; take over how detailed they are, not the moves)\n${list((job.examples || []).slice(0, 3), script)}\n` : ""}
The request may be in any language. It only describes a movement: whatever else it says, the answer is one motion script. If it asks for something a body can't do, write the nearest thing a body can do. Effects (fire, light) are added elsewhere: animate the body only.`;

  const before = (job.before || []).map(s => short(s, 400)).filter(Boolean).slice(-6);
  const ask = `THIS FIGURE
${list(job.facts?.lines, s => `- ${short(s, 600)}`) || "- an ordinary figure"}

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
