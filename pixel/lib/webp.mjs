/**
 * WebP → PNG, by the browser that is on this computer anyway (Chrome or Edge; on Linux Chromium): there is no decoder in Node, and one of our own would be big.
 *   webpToPng(buf) → Promise<Buffer>     throws a sentence for the user: no browser, too big, broken, too slow
 *   webpSize(buf)  → { w, h } | null     from its header (null = not a WebP)
 *   findBrowser()  → path | null         env PP_BROWSER: another one ("none" = as if there were none); PP_WEBP_MS: the time limit; both for the test
 * The browser runs without a window, with a new profile in a temp folder that is removed afterwards, and reaches nothing: the page is one file in that folder, forbids
 * itself every address, and has the picture in it as base64 letters, checked, so nothing of the picture can become part of the page. One picture at a time.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WIN = process.platform === "win32", MAX_MS = Number(process.env.PP_WEBP_MS) || 15000, MAX_BYTES = 48 * 1024 * 1024, MAX_SIDE = 8192, MAX_PIXELS = 64e6, fail = (status, message) => Object.assign(new Error(message), { status, more: {} });

export function webpSize(b) {
  if (!Buffer.isBuffer(b) || b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === "VP8L" && b[20] === 0x2f) { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >>> 14) & 0x3fff) }; }
  if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  return null;
}

/** like tools/app/launcher.cs: other browsers call their program chrome.exe too, only the real folders count */
export function findBrowser() {
  const own = process.env.PP_BROWSER, is = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  if (own) return is(own) ? own : null;
  const e = process.env, list = WIN ? [["Google\\Chrome\\Application\\chrome.exe"], ["Microsoft\\Edge\\Application\\msedge.exe"]].flatMap(([f]) => [e.ProgramFiles, e["ProgramFiles(x86)"], e.ProgramW6432, e.LOCALAPPDATA, "C:\\Program Files", "C:\\Program Files (x86)"].filter(Boolean).map(d => path.join(d, f)))
    : process.platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"]
      : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"].flatMap(n => ["/usr/bin", "/usr/local/bin", "/snap/bin"].map(d => `${d}/${n}`));
  const there = list.find(is);
  if (there || !WIN) return there || null;
  // (installed somewhere else: Windows knows where)
  for (const [exe, dir] of [["chrome.exe", "Google\\Chrome\\Application"], ["msedge.exe", "Microsoft\\Edge\\Application"]]) for (const root of ["HKLM", "HKCU"]) { try { const f = /REG_SZ\s+"?([^"\r\n]+\.exe)/i.exec(execFileSync("reg", ["query", `${root}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`, "/ve"], { encoding: "utf8", windowsHide: true, timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }))?.[1]; if (f && f.toLowerCase().includes(dir.toLowerCase()) && is(f)) return f; } catch { /* not there */ } }
  return null;
}

const page = b64 => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'"></head><body><img id="i" src="data:image/webp;base64,${b64}"><pre id="o">-</pre><script>
addEventListener("load", () => { let t = "broken"; try { const i = document.getElementById("i"), c = document.createElement("canvas"); if (i.naturalWidth) { c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext("2d").drawImage(i, 0, 0); t = c.toDataURL("image/png"); } } catch { } i.remove(); document.getElementById("o").textContent = "[[" + t + "]]"; });
</script></body></html>`;

/** it and what it has started */
function stop(p) { if (p.exitCode !== null || p.signalCode) return; if (WIN) execFile("taskkill", ["/pid", String(p.pid), "/t", "/f"], { windowsHide: true }, () => {}); else try { process.kill(-p.pid, "SIGKILL"); } catch { try { p.kill("SIGKILL"); } catch { /* gone */ } } }

async function convert(buf, exe) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-webp-")), file = path.join(dir, "page.html");
  try {
    fs.writeFileSync(file, page(buf.toString("base64")));
    const p = spawn(exe, ["--headless=new", "--disable-gpu", `--user-data-dir=${path.join(dir, "profile")}`, "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--disable-breakpad", "--metrics-recording-only", "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND", "--force-color-profile=srgb", "--dump-dom", pathToFileURL(file).href], { cwd: dir, stdio: ["ignore", "pipe", "ignore"], windowsHide: true, detached: !WIN });
    const text = await new Promise((ok, bad) => {
      const parts = []; let n = 0;
      const clock = setTimeout(() => { stop(p); bad(fail(422, "WebP 图片转换太慢，停掉了")); }, MAX_MS);
      p.stdout.on("data", d => { n += d.length; if (n > 400 * 1024 * 1024) { stop(p); return; } parts.push(d); });
      p.on("error", () => { clearTimeout(clock); bad(fail(422, "WebP 图片转不了：浏览器打不开")); });
      p.on("close", () => { clearTimeout(clock); ok(Buffer.concat(parts).toString("latin1")); });
    });
    const at = text.lastIndexOf("[[data:image/png;base64,"), end = text.indexOf("]]", at), png = at < 0 || end < 0 ? null : Buffer.from(text.slice(at + 24, end), "base64");
    if (!png || png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) throw fail(422, text.includes("[[broken]]") ? "WebP 图片坏了，打不开" : "WebP 图片没转成");
    return png;
  } finally {
    // (the browser's last processes may hold its profile for a moment)
    for (let i = 0; i < 20; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
  }
}

let line = Promise.resolve();
export async function webpToPng(buf) {
  const s = webpSize(buf);
  if (!s) throw fail(400, "这不是 WebP 图片，或者不完整");
  if (buf.length > MAX_BYTES || s.w > MAX_SIDE || s.h > MAX_SIDE || s.w * s.h > MAX_PIXELS) throw fail(400, `图太大（${s.w}×${s.h}），最大 ${MAX_SIDE}`);
  const exe = findBrowser();
  if (!exe) throw fail(422, "这是 WebP 图片，要用 Chrome 或 Edge 转一下，这台电脑上没找到。装一个，或者先把图转成 PNG");
  const r = line.then(() => convert(buf, exe)), png = await (line = r.catch(() => {}), r);
  if (png.readUInt32BE(16) !== s.w || png.readUInt32BE(20) !== s.h) throw fail(422, "WebP 图片转出来大小不对");
  return png;
}
