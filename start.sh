#!/bin/sh
# 技能特效工作台（macOS / Linux）。关掉终端就停止。
cd "$(dirname "$0")/vfx" || exit 1
command -v node >/dev/null 2>&1 || { echo "没找到 Node.js，请先安装 Node 20 以上：https://nodejs.org"; exit 1; }
( sleep 2; if command -v open >/dev/null 2>&1; then open http://127.0.0.1:4180/app/; else xdg-open http://127.0.0.1:4180/app/; fi ) >/dev/null 2>&1 &
exec node vfx-studio/server.mjs
