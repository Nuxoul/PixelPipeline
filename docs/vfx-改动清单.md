# 对 anormal-vfx-pix 的改动清单

上游：https://github.com/AlanUncommon/anormal-vfx-pix ，引入时的版本 `d71b5d9`（2026-12-05）。
原则：新功能放新文件，原文件只加几行钩子，方便以后 `git subtree pull`。

## 新增文件（上游没有，不会冲突）

| 文件 | 作用 |
|---|---|
| `vfx-studio/sdk/export/engine-export.js` | 导出核心：合成前后层、对齐弹头、裁空白、挑帧、最近邻放大、拼图集；生成通用 / Roblox / Unity / Godot 文件；Roblox 播放模块源码也在这里 |
| `vfx-studio/sdk/export/node-export.mjs` | Node 侧：编译特效（用页面同一个 `compileFile`）、渲染、烘焙音效、写文件 |
| `vfx-studio/sdk/cli/engine-export.mjs` | 命令行批量导出 |
| `vfx-studio/pp-routes.mjs` | 服务端接口 `/api/pp/export/engine`、`/api/pp/open-folder`、`/api/pp/models`（取模型列表；表单没填密钥时，只在地址和已保存的是同一个网站时才用已保存的密钥） |
| `vfx-studio/app/pp/engine-export-modal.js` | 「导出到引擎」窗口 |
| `vfx-studio/app/pp/model-list.js` | 给上游「AI 通道配置」窗口加「获取模型列表」按钮（OpenAI / Anthropic 两栏）；出图 / 语音 / 向量模型打标签并提示；测连通失败时补一句大白话。靠 DOM id 挂上去，没改 `ai-config-modal.js` |
| `vfx-studio/app/pp/pp.css` | 窗口样式；隐藏我的世界相关按钮 |

## 改了的上游文件（合并时注意）

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/server.mjs` | 1. 引入 `pp-routes.mjs`；2. 加 `SHOW_MC` 常量，默认不列出 mc3d 模板（设环境变量 `VFX_SHOW_MC=1` 就重新列出来）；3. `handleApi` 开头把 `/api/pp/` 交给 `handlePixelPipelineApi` |
| `vfx-studio/app/index.html` | 1. 引入 `pp/pp.css`；2. 右侧导出区加「导出到引擎」按钮 `#sp-btn-engine`；3. 引入 `pp/engine-export-modal.js`、`pp/model-list.js` |

页面读当前特效用的是上游 `main.js` 末尾已有的 `window.__vfxStudio.tabs`，`main.js` 没改。
