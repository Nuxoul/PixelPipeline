// Fake AI services for ai-motion.test.mjs: OpenAI-compatible, Anthropic-compatible, and a local CLI. No real AI, no money.
//   startFakes(port, { seen })   both HTTP services on one port: /v1/chat/completions, /v1/messages. seen: every request is noted there
//   node ai-motion-fakes.mjs cli <notes file> …   what the fake `claude` on the PATH runs: reads the prompt, answers like `claude -p --output-format stream-json`
// What they answer is in the request: "#good", "#fence", "#talk", "#broken" (wrong first, then right), "#always" (always broken), "#no" (words only), "#long", "#slow"
// (never finishes), "#odd" (an elbow bent the wrong way, every time), "#fix" (the same, right after a correction), "#key" (an error that quotes the key), "#evil".
import http from "node:http";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const SCRIPT = {
  id: "flip_kick", name: "空翻踢", kind: "attack", about: "往后翻一圈，落地再踢", needs: null, frames: 14, fps: 12, loop: false, hit: [11],
  keys: [
    { f: 1, hips: [0, 0], near: { arm: [20, 40], foot: [0.1, 0], plant: true }, far: { arm: [-20, 40], foot: [-0.1, 0], plant: true } },
    { f: 3, hips: [0, -0.25], lean: 15 },
    { f: 11, ease: "in", hips: [0.1, -0.05], lean: -15, near: { arm: [-30, 30], foot: [0.75, 0.7], plant: false }, far: { arm: [60, 60], foot: [0, 0], plant: true } },
    { f: 14, hips: [0, 0], lean: 0, near: { arm: [20, 40], foot: [0.1, 0], plant: true }, far: { arm: [-20, 40], foot: [-0.1, 0], plant: true } }
  ]
};
const good = JSON.stringify(SCRIPT), fence = s => "```json\n" + s + "\n```";
/** text: the whole conversation; again: is it a correction? → what the model says, or { wait } / { error } */
export function answerTo(text, again) {
  const has = t => text.includes(t);
  if (has("#slow")) return { wait: true };
  if (has("#key")) return { error: true };
  if (has("#fence")) return fence(JSON.stringify(SCRIPT, null, 2));
  if (has("#talk")) return `当然！先蹲下再翻（大约 {3} 帧），像这样：\n\n${good.slice(0, -1)}, // 就这样\n}\n\n希望你喜欢 {:-)`;
  if (has("#broken")) return again ? fence(good) : fence(good.slice(0, -40));
  if (has("#always")) return fence(good.slice(0, -40));
  if (has("#odd") || (has("#fix") && !again)) return good.replace('"arm":[20,40]', '"arm":[20,-90]');
  if (has("#no")) return "对不起，我不能帮你做这个。";
  if (has("#long")) return "啊".repeat(70000);
  if (has("#evil")) return fence(good.replace('"keys"', '"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"run":"require(\'fs\')","keys"'));
  return good;
}

export function startFakes(port, { seen, key }) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", d => { body += d; }).on("end", () => {
      const j = JSON.parse(body), anthropic = req.url.startsWith("/v1/messages"), msgs = j.messages, note = { url: req.url, auth: req.headers.authorization || req.headers["x-api-key"] || "", system: anthropic ? j.system : msgs[0].content, messages: anthropic ? msgs : msgs.slice(1), closed: false };
      if (typeof note.system !== "string") note.system = JSON.stringify(note.system);
      seen.push(note);
      res.on("close", () => { if (!res.writableEnded) note.closed = true; });
      const textOf = m => (typeof m.content === "string" ? m.content : m.content.map(c => c.text || "").join("")), a = answerTo(textOf(note.messages[0]), note.messages.length > 1);
      if (a.error) { res.writeHead(401, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${key}` } })); return; }
      if (!j.stream) { res.writeHead(200, { "Content-Type": "application/json" }); if (!a.wait) res.end(JSON.stringify(anthropic ? { content: [{ type: "text", text: a }], stop_reason: "end_turn" } : { choices: [{ message: { content: a }, finish_reason: "stop" }] })); return; }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const ev = (type, o) => res.write(`${anthropic ? `event: ${type}\n` : ""}data: ${JSON.stringify(anthropic ? { type, ...o } : o)}\n\n`), say = t => (anthropic ? ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: t } }) : ev("", { choices: [{ delta: { content: t } }] }));
      if (anthropic) { ev("message_start", { message: { content: [] } }); ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }); }
      if (a.wait) { say("{"); return; }
      for (let i = 0; i < a.length; i += 400) say(a.slice(i, i + 400));
      if (anthropic) { ev("content_block_stop", { index: 0 }); ev("message_delta", { delta: { stop_reason: "end_turn" } }); ev("message_stop", {}); res.end(); } else { ev("", { choices: [{ delta: {}, finish_reason: "stop" }] }); res.end("data: [DONE]\n\n"); }
    });
  });
  return new Promise(ok => server.listen(port, "127.0.0.1", () => ok(server)));
}

// ─── the fake CLI ───
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "cli") {
  let text = "";
  process.stdin.on("data", d => { text += d; }).on("end", () => {
    fs.appendFileSync(process.argv[3], JSON.stringify({ pid: process.pid, args: process.argv.slice(4), text }) + "\n");
    const user = text.slice(text.indexOf("[USER]")), a = answerTo(user, user.includes("[ASSISTANT]")), out = o => process.stdout.write(JSON.stringify(o) + "\n");
    if (a.wait) { setInterval(() => {}, 1000); return; }
    if (a.error) { process.stderr.write("API Error: 401 Invalid API key sk-ant-cli-secret-999\n"); process.exit(1); }
    for (let i = 0; i < a.length; i += 400) out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: a.slice(i, i + 400) } } });
    out({ type: "result", result: a });
  });
}
