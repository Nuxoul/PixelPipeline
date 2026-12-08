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
| `vfx-studio/app/pp/model-list.js` | 给上游「AI 通道配置」窗口加「获取模型列表」按钮（OpenAI / Anthropic 两栏）；出图 / 语音 / 向量模型打标签并提示；测连通失败时补一句大白话（包括「这个站只让编程客户端用」→ 走本机 CLI）；站点只收 /responses 时出一个「换成 Responses 再测一次」按钮。靠 DOM id 挂上去 |
| `vfx-studio/ai/pp-responses.mjs` | OpenAI 兼容通道的「接口类型 = Responses」：把 generator 拼好的 Chat Completions 请求改成 `POST /responses`（系统提示 → `instructions`，消息 → `input`，`max_tokens` → `max_output_tokens`，带 `store:false`），回来的 SSE / JSON 再改回 Chat Completions 的样子，所以上游的流式保活、思考接力、截断续写、400 参数自动调整原样能用；站点 400 时的几种自动调整（不收 max_output_tokens / reasoning / store / instructions） |
| `vfx-studio/ai/pp-motion.mjs` | 让 AI 做骨骼动作：提示词、从回答里找出 JSON、时间和长度上限、取消。用的就是「AI 通道配置」里那个通道（`generator.mjs` 的 `invokeModel` / `readAiConfig`），只给 `pp-routes.mjs` 用。见下面「让 AI 做骨骼动作」 |
| `vfx-studio/app/pp/pp.css` | 窗口样式 |
| `vfx-studio/app/pp/rig-stage.js`、`rig-stage.css` | 从骨骼编辑器打开时，预览里站的是那个人物、放那个动作，特效的位置和时间就是关键帧上的；一条小栏可以换回普通小人。存了、改名、挪地方会告诉骨骼编辑器；切走窗口时没存完的马上存。见下面「和骨骼编辑器配合」 |
| `vfx-studio/sdk/export/pp-clip.js` | 一个特效 → 一条横条图加锚点、命中帧、怎么飞（页面和服务端都能用） |
| `vfx-studio/sdk/export/pp-effects.mjs` | 特效清单、指纹、横条图、声音、复制一份，给 `pp-routes.mjs` 用 |

## 改了的上游文件（合并时注意）

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/server.mjs` | 1. 引入 `pp-routes.mjs`；2. `handleApi` 开头把 `/api/pp/` 交给 `handlePixelPipelineApi`；3. 删了 `/api/export/mc3d`，保存文件前先 `dropRemovedMcParts()`（见下面「删掉的上游功能」） |
| `vfx-studio/ai/generator.mjs` | 1. 引入 `pp-responses.mjs`；2. `CONFIG_PATH` 可用环境变量 `VFX_AI_CONFIG` 换成别的文件（测试用，不碰真配置）；3. 配置多一个字段 `openaiApi`（`chat` 默认 / `responses`），老配置没有这个字段读出来是 `chat`；4. `singleOpenAiChatTurn` 里 `openaiApi === "responses"` 时换地址、换请求体、换回复读法（各一行）；400 时多一行 Responses 的参数调整；Chat 路径的报错里提到 /responses 时补一句「去接口类型选 Responses」；5. `testAiConnection` 显示的地址按接口类型；6. `invokeModel` 前面加了 `export`（`pp-motion.mjs` 用）；7. Windows 上停本机 CLI：等 `taskkill /T` 杀完整棵进程再杀外壳（原来同时杀，里面的 claude 找不到了，取消以后还在跑、还在用额度） |
| `vfx-studio/app/ai-config-modal.js` | OpenAI 兼容页加「接口类型」下拉（Chat Completions / Responses，存进 `openaiApi`），上面的 `POST …· SSE` 和下面的说明跟着变；顶上按钮的悬停说明带上 Responses |
| `vfx-studio/app/index.html` | 1. 引入 `pp/pp.css`；2. 右侧导出区加「导出到引擎」按钮 `#sp-btn-engine`；3. 引入 `pp/engine-export-modal.js`、`pp/model-list.js` |

页面读当前特效用的是上游 `main.js` 末尾已有的 `window.__vfxStudio.tabs`，`main.js` 没改。

## 删掉的上游功能（2026-12-07）

用户说不需要：**我的世界 3D 着色器（`mc_shader`）和 MC 后处理（`mc_postfx`）**，连同只为它们存在的 `3D MC` 预览和 `vfx.mjs mc3d` 导出一起删了。2D 翻转书导出 `vfx.mjs mc`（`docs/minecraft-bridge.md` 一～六节）保留。以后 `git subtree pull` 时这些文件会冲突，按「删掉」处理。

- 整个删掉：`sdk/mc3d/`（6 个文件）、`sdk/assets/mc-shaders/`、`sdk/assets/mc-postfx/`、`app/stage-3d.js`、`sdk/core/noise-baker.js`（只有 3D 用）、`sdk/templates/mc3d_*.vfx.json`（3 个）、`docs/assets/mc3d_*.gif` 和 `studio_mc3d_preview.png`。
- 改了：`sdk/core/categories.js`（去掉两种节点和 `mc3d` 管线，加 `REMOVED_NODE_TYPES`）、`sdk/core/vfx-file.js`（去掉 3 个 mc3d 预设；加 `dropRemovedMcParts()`：去掉旧文件里的这两种节点、连到它们的线、`mc3d` 改成 `pixel`、去掉 3D 预览设置；检查文件时这两种节点只算提醒不算错）、`sdk/assets/registry.js`、`sdk/schema/vfx-file.schema.json`、`sdk/cli/vfx.mjs`（去掉 `mc3d` 命令和 `list` 里的两项）、`app/main.js`（打开文件时去掉旧节点并提示）、`app/stage-panel.js`、`app/index.html`、`app/styles.css`、`app/graph-canvas.js`、`app/graph-state.js`、`app/file-tree.js`、`app/project-fs.js`、`docs/minecraft-bridge.md`（删第七节）、`README.md`。
- 我们自己的 `pp/engine-export-modal.js`、`sdk/export/node-export.mjs`、`sdk/cli/engine-export.mjs` 原来遇到 `mc3d` 文件就拒绝 / 跳过，也去掉了（旧文件按 2D 部分导出）。

## 特效效果改进（2026-12-07）

起因：用户说「特效工作台优化一下效果」。先把所有模板放在 54 像素高的人物旁边出图找毛病（`out/vfxsurvey/`），再按毛病改。代码里每处都标了 `// PixelPipeline:`；前后对比图在 `out/vfxfix/`。

### 颜色和拖尾（引擎内核）

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/sdk/core/pipeline.js` | 1. `resolveLayerPalette()`：图层没接色板时依次用 元素节点接的色板 → 元素自带颜色 → 主体的 `defaultPalette`，都没有才用 `mono`（原来直接 `mono`，烈焰斩 / 核爆 / 虚空聚能 / 雷击火花是灰的）；「白模」照样显式设 `mono`，不受影响。2. `renderClipFrame()` 收第 4 个参数 `{ whitebox }`（`app/main.js` 一直在传，原来没收） |
| `vfx-studio/sdk/core/compositor.js` | 只输出色板里的颜色、完全不透明：身后层 RGB×0.72 → 暗一档（level−1）；光照叠加 → 光照 ≥ 1.25 且 level ≥ 2 时亮一档（level+1）；外圈半透明 Bayer 发光点去掉（`glow` 参数保留但不用了）；色板不到 7 档时不再读到 undefined |
| `vfx-studio/sdk/core/projectile.js` | 1. 拖尾按像素长度取点（每像素 2 个），不再一节一节；2. 暗边只描最外圈（新文件 `sdk/core/outer-rim.js` 的 `addOuterRim()`），不再把拖尾里的空隙填成暗竖纹；3. 贴图调用改成上游贴图要的对象参数 `sample({ s, v, rel, ... })`（原来传错，接了贴图的拖尾一直是同一个暗色）；4. 弹头画在拖尾上面，轮廓不被拖尾吃掉 |
| `vfx-studio/sdk/core/outer-rim.js`（新） | 只给形状外面的空像素描暗边，内部 1 像素小洞用周围最暗的档补上 |

结果：15 个模板每个只用 5～7 种颜色（原来 7～264 种），色板外的颜色和半透明像素都是 0。

### 贴图和节点小字

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/sdk/core/beam.js` | 贴图调用改成对象参数（原来传错，激光接了贴图也只多一圈固定暗色）；`s` 按像素算、每帧往目标流 6 px，去掉 `% 1` 造成的接缝 |
| `vfx-studio/sdk/core/custom-shape.js` | 同样的贴图传参错误（自由线 / 椭圆整条一个暗色，雷电笔触画不出来）；亮刃放在弯曲外侧（新函数 `convexSign()`），椭圆亮边在外圈 |
| `vfx-studio/app/graph-canvas.js` | 节点「色板」口旁的小字跟实际颜色一致：已着色 / 自动（元素色）/ 自动（主体色）/ 白模 |

### 导出、预览、AI 自检

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/sdk/export/engine-export.js`（我们的） | 1. 四个目标都去掉首尾空帧（循环特效不去，选项 `trimFrames`）；2. 命中时间 `findHitFrames()`：通用 JSON `meta.pixelVfx.hitTime`、Roblox 配置 `HitTime` / `HitTimes` + 播放模块 `onHit`、Unity `<名字>_info.json`、Godot 根节点 `get_meta("hit_time")`；3. Roblox 贴图：格子数 = 要播的帧数（Roblox 不管格子有没有画都按顺序全播），≤16 帧 4×4、每帧最近邻放大到最大整数倍（上限 8），可选 `layout: "custom"`（Roblox 2025-10 的 Custom 布局，还是测试版，不是默认）；4. 飞行类特效跟弹头对齐差一帧的旧问题 |
| `vfx-studio/sdk/export/node-export.mjs`（我们的） | 去掉开头空帧时音效同步切，5ms 淡入 |
| `vfx-studio/sdk/cli/engine-export.mjs`（我们的） | `--keep-empty-frames`、`--roblox-layout custom`、`--roblox-max-scale` |
| `vfx-studio/app/pp/engine-export-modal.js`（我们的） | 「首尾空帧」下拉、「自定义格子」；结果显示贴图大小、格子数、删了几帧、命中时间 |
| `vfx-studio/app/pp/ref-figure.js`、`ref-figure.css`（新） | 预览里的参考人物（默认 54px，16–160 可调，带标尺，设置存 localStorage `pp.refFigure.v1`） |
| `vfx-studio/app/stage-panel.js` | 预览设置加「参考人物 [显示] [身高]」；所有预览模式都画参考人物（受击 / 地面 / 环绕 / 弹道里代替木桩）；只画在预览画面上，导出不经过 |
| `vfx-studio/ai/sandbox-worker.mjs` | AI 写完特效后的自检加四条，不过就把原因发回 AI 重写：太大（> 108px）、空的时刻 > 40%、最暗一级 > 55%、孤立单点 > 15% |

### 内置模板：大小、节奏、形状

参照 54px 高的人物：大小约 1～1.5 倍、没有空帧、最亮那一下停 1～2 帧。详细的每个模板改前 / 改后见 `out/vfxfix/tpl-notes.md`（不进 git，要点抄在这里）。

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/sdk/templates/*.vfx.json`（13 个；寒霜光环、圣光护盾没动） | 缩小、去空帧；月牙从脑后过头顶落到身前、过头顶那段在人物身后；烈焰斩改成绕身体的横扫；冲刺改成身后速度线；受击改成不对称星芒；雷击改成头顶劈下的闪电（azure 色板）；聚能改成往里收的光环 + 核心；黑洞盘面会转、远半边在身后；核爆改成 1 秒的亮火球；冰箭、奥术弹加了命中；灼烧改成贴身火舌。`playback.frames` 都写成实际帧数（它只是下限，编译时会按图层拉长，原来 20 是过时的） |
| `vfx-studio/sdk/assets/bodies/pp-bodies.js`（新） | 6 个新主体：刀光火花 `slash_sparks`、疾冲速度线 `dash_streaks`、星爆受击 `impact_star`、落雷电火花 `thunder_spark`、火球爆燃 `flame_burst`、聚能蓄力 `gather_charge` |
| `vfx-studio/sdk/assets/bodies/index.js` | 注册 `PP_BODIES`；`black_hole`、`nuclear_plume` 重做（id、名字、音色不变，时长 1.0s） |
| `vfx-studio/sdk/core/emitter.js` | `rise` 图案接火元素或不接元素时画尖头火舌（`renderFlames()` / `drawFlameTongue()`），接别的元素还是原来的气泡 |
| `vfx-studio/sdk/assets/elements/index.js` | 元素装饰跟着它长出来的像素走前后层（原来一律在身前）；火元素「在动」改用平均流向，爆炸类火焰不再往下淌 |
| `vfx-studio/sdk/assets/traits/edge_crackle.js`、`cross_flare.js` | 电弧 / 星芒跟着起点像素走前后层 |
| `vfx-studio/sdk/assets/textures/crescent_blade.js`、`flame_ribbon.js` | 峰值后多停 1～2 帧（hold 0.08 / 0.12 → 0.22） |
| `vfx-studio/app/graph-state.js` | 只加注释：`playback.frames` 是下限 |

## 和骨骼编辑器配合（2026-12-08）

用户要的：动画的关键帧能发出特效。约定在 `docs/动画特效-接口约定.md`。特效工作台这边：

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/app/main.js`（上游，4 处，都标了 `// PixelPipeline:`） | 1. 引入 `pp/rig-stage.js`；2. 点「播放」：有人物时从动作开头放，声音等特效开始才响（`ppRigStage.rewind`）；3. 主循环里下一帧先问 `ppRigStage.step`，没有人物时返回 null，和原来一样；4. `boot()` 里先调 `ppRigStage.start`，网址带 `pp-key` 就打开那个特效，不带就照旧打开第一个文件 |
| `vfx-studio/app/stage-panel.js`（上游，2 处） | 引入 `drawRigStage`；`renderFrameToCanvas` 开头一行：有人物就由它画整张预览 |
| `vfx-studio/pp-routes.mjs`（我们的） | 多 4 个接口：`GET /api/pp/effects`、`/api/pp/clip`、`/api/pp/sound`，`POST /api/pp/effects/new` |
| `vfx-studio/sdk/export/engine-export.js`（我们的） | 导出 `buildHeadTargets`；`prepareFrames` 多返回 `shifts` |
| `vfx-studio/sdk/export/node-export.mjs`（我们的） | 导出 `encodeTrimmedWav` |

`rig-stage.js` 另外在 `fsClient` 这个对象上包了一层 `saveNow` 和 `move`（不改 `project-fs.js`），用来通知骨骼编辑器。只认本机（127.0.0.1 / localhost）的网址和消息。

## 让 AI 做骨骼动作（2026-12-08）

约定见 `动作库-接口约定.md`。像素工作台的骨骼编辑器里「让 AI 做一个」，用的是特效工作台配好的那个 AI（三种通道都行），**配置只有一份**。

- `pp-routes.mjs`：`GET /api/pp/ai/motion`（有没有配好、是哪个通道，不给密钥）、`POST /api/pp/ai/motion`（像素服务发来这个人物的比例和他的一句话，不是提示词；提示词在 `ai/pp-motion.mjs` 里拼）。一行一个 JSON 地回（进度、心跳、结果），对方挂断就把 AI 停掉。别的网页不能用，要 JSON。
- AI 回来的只当数据：`JSON.parse`，不执行。检查和改错（最多再问两次）在像素服务 `pixel/lib/motion-routes.mjs`。
- 报错里的密钥都去掉再给出去。一次回答最多 240 秒、6 万字，同时最多两个。
- 网址带 `pp-ai=1` 就打开 AI 通道配置（`app/pp/rig-stage.js`），骨骼编辑器里「去配 AI」用。
- 测试不碰真的 AI：`VFX_AI_CONFIG` 换配置文件，**还要换 `HOME`（Windows 是 `USERPROFILE`）和 `PATH`**，不然没有配置时会用电脑上装着的 claude / codex / gemini。
