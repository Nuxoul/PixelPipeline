// node pixel/test/start-check.test.mjs — the check that 「现在重启」 runs first (start.mjs --check) passes: it loads every file of
// pixel/lib in the main thread, so a file made for a worker must not need one when it is only loaded (twice it didn't, 2026-12-09 / 10)
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
try { execFileSync(process.execPath, [path.join(ROOT, "start.mjs"), "--check"], { cwd: ROOT, stdio: "pipe", timeout: 120000 }); console.log("OK   start.mjs --check passes\nall passed"); }
catch (err) { console.log(`FAIL start.mjs --check: ${String(err.stderr || err.message).slice(0, 600)}\n1 failed`); process.exit(1); }
