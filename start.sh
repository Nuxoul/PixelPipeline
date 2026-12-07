#!/bin/sh
# 像素工作台 + 技能特效工作台（macOS / Linux）。关掉终端就停止。
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "没找到 Node.js，请先安装 Node 20 以上：https://nodejs.org"; exit 1; }
exec node start.mjs "$@"
