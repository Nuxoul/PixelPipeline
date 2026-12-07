#!/usr/bin/env node
/**
 * 一次启动两个工作台：技能特效（vfx/）和像素（pixel/），然后打开浏览器。
 *   node start.mjs            （start.cmd / start.sh 就是调这个）
 *   node start.mjs --no-open  不自动开浏览器
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`需要 Node.js 20 以上，现在是 ${process.versions.node}。去 https://nodejs.org 装新版。`);
  process.exit(1);
}

const children = [];
function run(label, args, cwd, env, urlRe) {
  return new Promise(resolve => {
    const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    children.push(p);
    let found = false;
    const timer = setTimeout(() => { if (!found) resolve(null); }, 10000);
    const onLine = chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (!line.trim()) continue;
        console.log(`[${label}] ${line}`);
        const m = urlRe.exec(line);
        if (m && !found) { found = true; clearTimeout(timer); resolve(m[0]); }
      }
    };
    p.stdout.on("data", onLine);
    p.stderr.on("data", onLine);
    p.on("exit", code => { console.log(`[${label}] 已退出（${code}）`); if (!found) { clearTimeout(timer); resolve(null); } });
  });
}

function openBrowser(url) {
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore" }).unref(); } catch { /* ignore */ }
}

const vfxUrl = await run("特效", ["vfx-studio/server.mjs"], path.join(ROOT, "vfx"), {}, /http:\/\/127\.0\.0\.1:\d+\/app\//);
const pixelUrl = await run("像素", ["server.mjs"], path.join(ROOT, "pixel"), { PP_VFX_URL: vfxUrl || "http://127.0.0.1:4180/app/" }, /http:\/\/127\.0\.0\.1:\d+\//);

console.log("");
console.log(`  像素工作台：${pixelUrl || "（没起来，看上面的报错）"}`);
console.log(`  技能特效工作台：${vfxUrl || "（没起来，看上面的报错）"}`);
console.log("  关掉这个窗口两个都会停。");
console.log("");
if (pixelUrl && !process.argv.includes("--no-open")) openBrowser(pixelUrl);

const stop = () => { for (const c of children) { try { c.kill(); } catch {} } process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
