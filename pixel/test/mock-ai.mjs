/**
 * Fake OpenAI-compatible image service for testing the workbench without spending money.
 *   node pixel/test/mock-ai.mjs [port=14299]      key: sk-test
 * Endpoints: GET /v1/models, POST /v1/images/generations, POST /v1/images/edits, POST /v1/chat/completions
 * Pictures look like upscaled pixel art (non-integer pixel size, soft edges, noise, solid background).
 * The prompt decides the layout:
 *   "N frames"            → N poses side by side in one row (sprite strip)
 *   "4 directions" / "8 directions" → that many views side by side
 *   "a grid of C columns and R rows" → poses in that grid
 *   "PARTS SHEET" (骨骼: parts.js partsPrompt) → a small figure taken apart (parts-figure.mjs); with MOCKBAD one whole figure
 *   background = "transparent" (Images API) → transparent background
 * Models whose id contains "image" or "banana" refuse chat completions (like real image models).
 */
import http from "node:http";
import { encodePng } from "../lib/png.mjs";
import { partsSheet } from "./parts-figure.mjs";

const PORT = Number(process.argv[2] || 14299);
const MODELS = ["gpt-image-mock", "nano-banana-mock", "gpt-5-mock", "text-embedding-mock"];

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

// a small character-ish sprite; pose shifts limbs, dir changes colours / facing
function sprite(n, pose, dir) {
  const img = new Uint8ClampedArray(n * n * 4);
  const body = [[200, 60, 60], [60, 110, 200], [90, 170, 90], [200, 160, 60]][dir % 4];
  const skin = [240, 200, 160], dark = [40, 30, 50];
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= n || y >= n) return; const i = (y * n + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  const cx = n >> 1, s = n / 32;
  const bob = Math.round(Math.sin(pose * 1.3) * s);
  for (let y = Math.round(6 * s); y < Math.round(13 * s); y++) for (let x = cx - Math.round(4 * s); x < cx + Math.round(4 * s); x++) put(x, y + bob, skin);   // head
  for (let y = Math.round(13 * s); y < Math.round(23 * s); y++) for (let x = cx - Math.round(5 * s); x < cx + Math.round(5 * s); x++) put(x, y + bob, body); // torso
  const leg = Math.round(Math.sin(pose) * 3 * s);
  for (let y = Math.round(23 * s); y < Math.round(29 * s); y++) {
    for (let x = 0; x < Math.round(3 * s); x++) { put(cx - Math.round(4 * s) + x + leg, y, dark); put(cx + Math.round(1 * s) + x - leg, y, dark); }
  }
  const arm = Math.round(Math.cos(pose) * 4 * s);
  for (let y = Math.round(14 * s); y < Math.round(21 * s); y++) for (let x = 0; x < Math.round(2 * s); x++) put(cx + Math.round(5 * s) + x, y + arm / 2 + bob, skin);
  if (dir % 4 !== 1) put(cx + Math.round(2 * s), Math.round(9 * s) + bob, dark); // eye (not on the back view)
  return img;
}

function fakePicture(prompt, seed, { transparent = false } = {}) {
  if (/PARTS SHEET/.test(prompt) && !/MOCKBAD/.test(prompt)) { const s = partsSheet(seed); return encodePng(s.w, s.h, s.rgba); }
  const frames = Math.min(16, Number(/(\d+)\s*(?:frames|帧)/i.exec(prompt)?.[1] || 0));
  const dirs = Number(/(\d+)\s*(?:directions|views|方向)/i.exec(prompt)?.[1] || 0);
  const count = frames || dirs || 1;
  // "a grid of C columns and R rows" → poses in a grid
  const gm = /grid of (\d+) columns and (\d+) rows/i.exec(prompt);
  const gcols = gm ? Number(gm[1]) : count, grows = gm ? Number(gm[2]) : 1;
  const n = 32, pitch = count > 1 ? (gm ? 12.4 : 9.7) : 29.3;
  const r = rng(seed);
  const cellW = Math.round(n * pitch + 24), cellH = Math.round(n * pitch + 40);
  const W = cellW * gcols, H = cellH * grows;
  const bg = /magenta|#ff00ff/i.test(prompt) ? [255, 0, 255] : [214, 220, 226];
  const bad = /MOCKBAD/.test(prompt);
  const out = new Uint8ClampedArray(W * H * 4);
  const sprites = Array.from({ length: count }, (_, i) => sprite(n, frames ? i * (6.283 / count) : 0, dirs && !frames ? i : 0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const col = Math.floor(x / cellW), row = Math.floor(y / cellH), k = row * gcols + col, lx = x - col * cellW - 12, ly = y - row * cellH - 20;
    const sx = Math.floor(lx / pitch), sy0 = Math.floor(ly / pitch), sy = bad ? n - 1 - sy0 : sy0;   // MOCKBAD: upside down too
    let c = bg, solid = false;
    if (k < count && sx >= 0 && sy0 >= 0 && sx < n && sy0 < n) {
      const i = (sy * n + sx) * 4;
      if (sprites[k][i + 3]) { c = [sprites[k][i], sprites[k][i + 1], sprites[k][i + 2]]; solid = true; }
      if (solid && bad) c = [c[2], c[0], c[1]];   // "MOCKBAD" in the prompt: a picture that is clearly wrong (tests)
    }
    const o = (y * W + x) * 4;
    for (let q = 0; q < 3; q++) out[o + q] = c[q] + (r() - 0.5) * 12;
    out[o + 3] = transparent && !solid ? 0 : 255;
  }
  return encodePng(W, H, out);
}

let seq = 1;
function readBody(req) {
  return new Promise(res => { const ch = []; req.on("data", c => ch.push(c)); req.on("end", () => res(Buffer.concat(ch))); });
}
const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  if ((req.headers.authorization || "") !== "Bearer sk-test") return send(res, 401, { error: { message: "Invalid API key" } });
  const body = await readBody(req);
  if (req.url === "/v1/models") return send(res, 200, { object: "list", data: MODELS.map(id => ({ id, object: "model", owned_by: "mock" })) });
  if (req.url === "/v1/images/generations" || req.url === "/v1/images/edits") {
    let prompt = "", n = 1, refs = 0, transparent = false;
    if (req.url.endsWith("generations")) { const j = JSON.parse(body.toString() || "{}"); prompt = j.prompt || ""; n = j.n || 1; transparent = j.background === "transparent"; }
    else {
      const t = body.toString("latin1");
      prompt = /name="prompt"\r\n\r\n([\s\S]*?)\r\n--/.exec(t)?.[1] || "";
      prompt = Buffer.from(prompt, "latin1").toString("utf8");
      n = Number(/name="n"\r\n\r\n(\d+)/.exec(t)?.[1] || 1);
      refs = (t.match(/name="image(\[\])?"; filename=/g) || []).length;
      transparent = /name="background"\r\n\r\ntransparent/.test(t);
    }
    const data = Array.from({ length: Math.min(4, n) }, () => ({ b64_json: fakePicture(prompt, seq++, { transparent }).toString("base64") }));
    return send(res, 200, { created: Date.now() / 1000 | 0, data, mock: { refs } });
  }
  if (req.url === "/v1/chat/completions") {
    const j = JSON.parse(body.toString() || "{}");
    if (/image|banana/.test(j.model || "") && !/banana/.test(j.model || "")) return send(res, 400, { error: { message: "This model is not supported on the Chat Completions endpoint" } });
    const text = (j.messages?.at(-1)?.content || []).find?.(p => p.type === "text")?.text || String(j.messages?.at(-1)?.content || "");
    const png = fakePicture(text, seq++).toString("base64");
    return send(res, 200, { id: "mock", object: "chat.completion", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "here you go", images: [{ type: "image_url", image_url: { url: `data:image/png;base64,${png}` } }] } }] });
  }
  send(res, 404, { error: { message: "not found" } });
}).listen(PORT, "127.0.0.1", () => console.log(`mock image AI on http://127.0.0.1:${PORT}/v1  (key sk-test)`));
