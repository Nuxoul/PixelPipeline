# 对 anormal-vfx-pix 的改动清单

上游：https://github.com/AlanUncommon/anormal-vfx-pix ，引入时的版本 `d71b5d9`（2026-12-05）。2026-12-09 同步到 v2.9（`7f4be55`）。
原则：新功能放新文件，原文件只加几行钩子，方便以后 `git subtree pull`。

## 同步到上游 v2.9（2026-12-09）

上游换了整个页面（React，`vfx-studio/ui/`），把服务端搬进 `host/core-handlers.mjs`。**老页面 `vfx-studio/app/` 没有了**：下面几节里写着 `app/…` 的是老页面上的改动，搬进新页面的放在 `vfx-studio/ui/src/pp/`，搬完一样就把那一行改过来。

**构建页面**（只有改了 `ui/`、`sdk/` 的人要做，用的人不用）：在 `vfx/` 里 `npm ci --ignore-scripts`，再 `npm run build`，然后把 `vfx-studio/ui-dist/` 一起提交。同样的源码每次构建出来的文件一样（换个文件夹也一样）。服务端在 `/app/` 提供它，运行时不要 `node_modules`。

**没要的**：Electron 桌面端（`electron/`、`electron-builder.yml`、`electron.vite.config.ts`、三个依赖）、我的世界 3D（上游留着，我们照旧删；新页面里的 3D 预览、模式切换、导出也去掉了，`MC_NODE_TYPES` 没有了）。

**老特效和以前一模一样**（画面和声音逐个像素、逐个采样比过）：

| 文件 | 为什么 |
|---|---|
| `sdk/assets/bodies/pp-classic-bodies.js`（新）、`bodies/index.js` | 上游重画了 `dimensional_slash`、`black_hole`、`nuclear_plume`、`hit_burst`。老的四个保留原来的 id 和样子，上游的新样子另外放，id 加 `_v29`，名字加「新版」 |
| `sdk/assets/elements/index.js` | 上游把元素自带的颜色去掉了；我们的没接色板时要用它，留着 |
| `sdk/core/compositor.js` | 还是只用色板里的颜色；上游新的半透明「软像素」也按同样的规则上色 |
| `sdk/core/pipeline.js`、`vfx-file.js` | 主体没有 `transform`（老文件）时按老办法放（`ppPlaced`），有了就按上游的仿射变换；没接色板时的颜色规则照旧 |
| `sdk/audio/pp-classic-audio.js`（新）、`clip-audio.js` | 上游重写了声音（更响，原来不出声的光环也出声）。没有任何一层选过新声音（`audioRecipe`）的特效用老的声音，选了就用新的 |

**服务端**（上游的 `server.mjs`、`host/core-handlers.mjs`，都标了 `PixelPipeline`）：原来的保护对新地址也一样有效。另外：

| 地址 | 和上游不一样的地方（`pp-host.mjs`，新） |
|---|---|
| `POST /api/export/save-local`、`PUT /api/settings` 的导出文件夹 | 上游能往任何文件夹写任何文件、直接盖掉。现在只能存图片、声音、视频、zip、JSON、文本，内容要和后缀对得上，不盖旧文件（加编号），不能存进工作台的程序、隐藏文件夹、网络地址 |
| `DELETE /api/cards` | 进回收站 `projects/.cards/.trash`，回答带 `bin`；`GET /api/pp/cards/bin`、`POST /api/pp/cards/restore { bin }` |
| `POST /api/cards/import-pixelfx` | 只收贴进来的内容；上游还能读这台电脑上的任何文件夹 |
| `DELETE /api/generated/entry`、`DELETE /api/shapes`、`PUT /api/catalog`（少了色板） | 进回收站，回答带 `bin`（`POST /api/pp/lists/restore { key: bin }`） |
| `GET /api/audio/…`、`POST /api/audio/fit` | 不去找、也不启动名叫 `earshot` 的程序（想用的人设 `PP_EARSHOT=1`），用自带的分析 |

**文件、列表、样子**（`ui/src/pp/` 里 `files-` 和 `look-` 开头的，都是我们的）：

| 文件 | 干什么 |
|---|---|
| `files-acts.ts` | 文件和各种列表的所有操作：新建（空的、模板、参考卡）、改名、复制、挪、删、导入，都能撤销。上游 store 里同名的动作换成这些（`setState`，上游文件没改）。关标签、改名、挪、删之前先把没存的存掉 |
| `files-Dock.tsx` | 左边：「我的特效」和「节点库」。代替上游的 `components/LeftResourceDock.tsx`（**删了**，以后同步它有改动就看看要不要搬过来） |
| `files-Tabs.tsx`、`files-hooks.ts` | 上面的标签和常用按钮；下次打开还是这些标签（这个窗口的 `pp.tabs`，老页面更新后刷新留下的也认；没有就用 `pp.vfx.tabs`）。没有文件时不自己建一个 |
| `files-cards.tsx` | 参考卡上的按钮：加进特效、用它新建、写进给 AI 的话 |
| `files-ask.tsx`、`files-windows.tsx`、`files-keys.ts` | 页面里的小窗口、菜单、带「撤销」的提示；回收站；快捷键窗口和快捷键（两处要一致） |
| `texts-files.ts` | 上面这些的中文和英文（`ppf.`）；节点类型叫什么 |
| `look.css`、`look-theme.tsx` | 把上游的颜色变量换成像素工作台的值，`workbench.css` 不改。深色浅色两个工作台一起换：端口不同看不到对方的 `localStorage`，用 cookie `pp_theme`；`pp_pixel` 是像素工作台的地址，给左上角的链接用（`pixel/web/js/theme.js`、`pixel/shared/first.js`） |

服务端 `pp-lists.mjs`（新）：`/api/pp/lists/…`。一个回收站放所有列表的东西（特效和文件夹在 `.mcp-trash`，参考卡在 `.cards/.trash`，形状、色板、AI 素材在 `.lists-trash`）；AI 素材改名（记在清单的 `title`，代码不动）、复制；参考卡变成能放进特效的主体（`card-use`，代码只在保护进程里跑，60 张自带的都试过）。

上游页面里的钩子（都标了 `PixelPipeline`）：`main.tsx`、`App.tsx`（左边、没有打开特效时的话、快捷键先问我们）、`ActivityRail.tsx`、`TopWorkspaceBar.tsx`（标签；「…」菜单换成外面的按钮）、`NodeCanvas.tsx`（改名不弹浏览器的框、节点类型不写英文）、`ReferenceGalleryView.tsx`、`CardEcosystemModal.tsx`、`PaletteEditorModal.tsx`（改已有的色板就改它，不是又多一个）、`SketchShapeModal.tsx`（同样；能复制一条线；画了东西关掉前先问）、`CurveEditorModal.tsx`（点到窗口外面不会丢掉改的弧线）、`PromptComposer.tsx`（打开页面时不抢键盘）、`InspectorPanel.tsx`、`SettingsView.tsx`、`StageViewport.tsx`、`studio-store.ts`（写到一半又改了不算存好；先开上次的标签）、`i18n/index.ts`（默认中文）。两个大的语言文件：中文整个改成大白话，没用到的和 3D 的删了。

服务端的上游文件：`host/core-handlers.mjs`（删形状、色板、AI 素材进回收站）、`ai/card-store.mjs`（页面存卡时叫 `sourceFiles`，原来代码会丢）。

测试：`pixel/test/fx-lists.test.mjs`。

**参考卡**（60 张自带的在 `sdk/cards/`，自己加的在 `projects/.cards/`）：卡里的代码上游是在页面里用 `new Function` 跑的。现在页面一律不跑，画面由保护进程画：`POST /api/pp/ai-draw { op: "card", id, rgb }`。自己加的卡和自带的同名时算外面来的（`builtin: false`，`overrides: true`）。

**AI 素材在新页面里**（`ui/src/pp/ai-assets.ts`）：只知道它们是什么，代码不进页面和后台线程。画面向服务要，见下面「舞台」。

**舞台**（`ui/src/pp/stage-*`，原来的 `app/stage-panel.js`、`app/pp/rig-stage.js`、`ref-figure.js`、`ai-draw.js`、`follow.js`、`restart.js`）。上游的新页面只剩透明底，场景、人物、触发帧都没有了：

| 文件 | 作用 |
|---|---|
| `stage-draw.ts`、`stage-scenes.js`、`stage-dummy.js`、`stage-ref-figure.ts` | 「游戏画面」：场景、参考人物（关掉就是木桩）、打中的反应、弹道从哪里出来。128 × 128 的和老页面一个像素不差；别的大小缩到一样大，人物站在中间那块 128 × 128 里（和 `pp-clip.js` 的 `effectMarks` 一致） |
| `stage-rig.ts` | 从骨骼页打开：那个人物放那个动作，特效的位置、大小、角度、翻转、层级、快慢、时间照关键帧。告诉骨骼页存了、改名了、挪了；切走窗口马上存 |
| `stage-look.ts` | 给 `StageViewport.tsx` 的钩子：现在画哪一种、特效在舞台上的哪一块、播放走一步、播放 / 暂停 |
| `stage-controls.tsx`、`stage.css`、`stage-state.ts`、`texts-stage.ts` | 舞台下面的小栏和设置，记在浏览器里的选择，中英文 |
| `stage-ai-draw.ts` | 用到 AI 素材的特效由服务画，拖动时只要最新的一帧；画不出来就在舞台下面用一句话说明 |
| `stage-save.ts` | 存一个打开的特效：同一个文件一次接一次，存的时候又改了的不会当成已经存了；改名、挪之前先存 |
| `stage-follow.ts` | 跟上 AI 经 MCP 的改动：标签改名、挪走、关掉、重新读；他没存完的不动。重新读的可以 Ctrl+Z 回到原来的 |
| `stage-restart.ts` | 「工作台有更新，重启才生效」，重启前先存，刷新后原来的标签都在 |
| `stage-start.ts` | 页面读完以后调一次 |

上游文件里的钩子（都标了 `PixelPipeline`）：

| 上游文件（`ui/`） | 改了什么 |
|---|---|
| `src/store/studio-store.ts` | 自动保存和 Ctrl+S 走 `saveTab`；`rebakeActive`、`previewSingleFrame` 遇到 AI 素材向服务要；`boot` 里调 `startStage`；`updateStageSetting` 以前从不存盘；只点一下手柄不再往文件里写 `transform`（老文件会因此变样）；第一次拖的时候按它自己的画布中心算；`mutateActiveFile` 多一个 `undoFrom` |
| `src/components/StageViewport.tsx` | 有 `useStageLook` 就由它画、由它定位置；播放走 `advance`、`togglePlay`；`<StageControls />` |
| `src/components/TransformGizmo.tsx` | 特效在人物身上转了、翻了，手柄跟着转；拖的时候播放停一下 |
| `src/components/MultiTrackTimeline.tsx` | 拖一条以后 Ctrl+Z 以前撤不回来；只点一下不算改 |
| `src/components/NodeCanvas.tsx`、`SketchShapeModal.tsx` | AI 素材的小图、笔触向服务要 |
| `src/App.tsx`、`src/utils/audio-player.ts`、`index.html` | 空格和播放按钮一样；暂停时声音也停；图标和 `/pp-shared/first.js` |

`POST /api/pp/ai-draw` 的回答多了每一层在画布上的范围（`op: "frame"` 的 `bounds`，`op: "clip"` 的 `telemetry` 每一行的 `minX`、`minY`、`maxX`、`maxY`），手柄要用。

**自检**：`ai/sandbox-worker.mjs` 有上游的新检查（画布大小、部件的时间和位置、暗边 / 色阶 / 死白）加我们原来的四条。MCP 送来的代码（`effect_code`）不查上游那三条画工，以前过得了的现在照样过。AI 的代码现在还能 `import` `pixelfx-kit.js`。AI 规划里的部件名会变成文件名，先洗干净。

**MCP 的短写法**：新页面里摆过的主体，`offsetX` / `offsetY` / `scale` 读写的是它的 `transform`。几个部件合成的节点（`composite`）短写法里看不到，改特效时原样留着。

### 导出和 AI（新页面，2026-12-09）

我们的都在 `vfx-studio/ui/src/pp/`，名字以 `export-`、`ai-` 开头；字在 `texts-export.ts`（中文、英文），样子在 `export.css`。

| 文件 | 作用 |
|---|---|
| `export-buttons.tsx` | 顶上的「导出到引擎」（主要的）和旁边的「图片 / 视频」（上游的 PNG 窗口、MP4、声音、打开导出的文件夹） |
| `export-engine.tsx` | 「导出到引擎」窗口：目标和选项和老页面一样，记住上次选的（同一个 `localStorage` 键）；少了素材、用到 AI 素材会说 |
| `export-notice.tsx` | 导出以后的一条：存在哪、打开文件夹；没有 ffmpeg 时说明白怎么装；设置里的导出文件夹不合适就不收，说原因 |
| `ai-settings.tsx`、`ai-channel.ts` | AI 通道：获取模型列表（出图 / 语音 / 向量的打标签）、接口类型 Chat Completions / Responses、「换成 Responses 再测一次」、本机 CLI。密钥不到页面上来，空着 = 不改。顶上的按钮写着现在用哪个；网址带 `pp-ai=1` 直接打开它 |
| `ai-words.ts` | 出错和自检没过的原因，换成大白话 |
| `ai-run.tsx` | 生成：先说大约几次请求，生成时和完了说用了几次；没过的原因；老页面有、上游没有的四种（飞行物、循环状态、条带笔触、色板）；条带的笔触（选、叫 AI 改、撤销）；画板窗口的过程、「立即出代码」、「按已有的思路继续」 |
| `ai-upstream.ts` | `UPSTREAM = false`：被我们的代替的那几块上游界面留在原处，不显示，以后同步容易 |
| `ai/pp-asked.mjs` | 数一次生成真的发了几次请求（`generator.mjs` 里三个发请求的地方各一行） |
| `sdk/export/pp-film.js` | 没有透明的视频：半透明的像素先算成黑底上的样子（原来 ffmpeg 把它当成不透明的） |

| 上游文件（都标了 `PixelPipeline`） | 改了什么 |
|---|---|
| `TopWorkspaceBar.tsx`、`SettingsView.tsx` | 换成我们的按钮和 AI 卡片；保存导出文件夹先问服务端 |
| `StageViewport.tsx` | 存好了、没存上、MP4 做不成都用我们的提示；很扁的画面不再被拉高 |
| `PromptComposer.tsx`、`SketchShapeModal.tsx` | 生成走 `ai-run.tsx` 的 `generate`；上面说的几样；输入法选字时的回车不算「生成」；自带的素材点「AI 修改」不再发请求 |
| `InspectorPanel.tsx` | 条带的笔触（一行） |
| `host/core-handlers.mjs` | 请求次数告诉页面；没有 ffmpeg 先说；视频最小边 16（原来 128） |
| `ai/sandbox-worker.mjs` | 最后一次放行的，把哪里没达标带回去，页面会说 |

**画面多大都对**：`engine-export.js` 里，比 128 大的画面放不进 Roblox 的一格时整个缩小（原来裁掉四周）；`pixel/shared/fx.js` 里半透明的像素盖在人身上是混色，不是换掉。`pixel/test/fx-big.test.mjs` 把四种引擎的每一帧、挂在人物上的横条图和页面上的画面逐个像素比。

**测试**：`pixel/test/fx-new.test.mjs`（新）、`own-page.test.mjs`（新地址）。上游自己的测试在 `vfx/tests/`，要在 `vfx/` 里跑 `npm test`；改了四处，都写了为什么。

## 新增文件（上游没有，不会冲突）

| 文件 | 作用 |
|---|---|
| `vfx-studio/sdk/export/engine-export.js` | 导出核心：合成前后层、对齐弹头、裁空白、挑帧、最近邻放大、拼图集；生成通用 / Roblox / Unity / Godot 文件；Roblox 播放模块源码也在这里 |
| `vfx-studio/sdk/export/node-export.mjs` | Node 侧：编译特效（用页面同一个 `compileVfxFile`）、渲染、烘焙音效、写文件 |
| `vfx-studio/sdk/cli/engine-export.mjs` | 命令行批量导出 |
| `vfx-studio/pp-routes.mjs` | 服务端接口 `/api/pp/export/engine`、`/api/pp/open-folder`、`/api/pp/models`（取模型列表；表单没填密钥时，只在地址和已保存的是同一个网站时才用已保存的密钥） |
| `vfx-studio/ai/pp-responses.mjs` | OpenAI 兼容通道的「接口类型 = Responses」：把 generator 拼好的 Chat Completions 请求改成 `POST /responses`（系统提示 → `instructions`，消息 → `input`，`max_tokens` → `max_output_tokens`，带 `store:false`），回来的 SSE / JSON 再改回 Chat Completions 的样子，所以上游的流式保活、思考接力、截断续写、400 参数自动调整原样能用；站点 400 时的几种自动调整（不收 max_output_tokens / reasoning / store / instructions） |
| `vfx-studio/ai/pp-motion.mjs` | 让 AI 做骨骼动作：提示词、从回答里找出 JSON、时间和长度上限、取消。用的就是「AI 通道配置」里那个通道（`generator.mjs` 的 `invokeModel` / `readAiConfig`），只给 `pp-routes.mjs` 用。见下面「让 AI 做骨骼动作」 |
| `vfx-studio/ai/pp-motion-guide.mjs` | 动作脚本怎么写（给 AI 看的话）：工作台自己的 AI（`pp-motion.mjs`）和 MCP 的 `motion_guide` 用同一份 |
| `vfx-studio/ai/pp-effect-form.mjs` | 特效的短写法：`.vfx.json` ↔ 一层一层的列表，和它的说明书。给 MCP 用，只有数据，没有代码 |
| `vfx-studio/app/pp/pp.css` | 窗口样式 |
| `vfx-studio/app/pp/bin.js` | 新建、复制副本、导入不盖掉同名的（自动加编号）；删除进回收站，有「撤销」；文件树上面的「回收站」按钮。服务端在 `pp-files.mjs`，和 MCP 删的是同一个回收站 `projects/.mcp-trash` |
| `vfx-studio/app/pp/rig-stage.js`、`rig-stage.css`（现在是 `ui/src/pp/stage-rig.ts`） | 从骨骼编辑器打开时，预览里站的是那个人物、放那个动作，特效的位置和时间就是关键帧上的；一条小栏可以换回普通小人。存了、改名、挪地方会告诉骨骼编辑器；切走窗口时没存完的马上存。见下面「和骨骼编辑器配合」 |
| `vfx-studio/sdk/export/pp-clip.js` | 一个特效 → 一条横条图加锚点、命中帧、怎么飞（页面和服务端都能用） |
| `vfx-studio/sdk/export/pp-effects.mjs` | 特效清单、指纹、横条图、声音、复制一份，给 `pp-routes.mjs` 用 |

## 改了的上游文件（合并时注意）

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/server.mjs` | 1. 引入 `pp-routes.mjs`；2. `handleApi` 开头把 `/api/pp/` 交给 `handlePixelPipelineApi`；3. 删了 `/api/export/mc3d`，保存文件前先 `dropRemovedMcParts()`（见下面「删掉的上游功能」） |
| `vfx-studio/ai/generator.mjs` | 1. 引入 `pp-responses.mjs`；2. `CONFIG_PATH` 可用环境变量 `VFX_AI_CONFIG` 换成别的文件（测试用，不碰真配置）；3. 配置多一个字段 `openaiApi`（`chat` 默认 / `responses`），老配置没有这个字段读出来是 `chat`；4. `singleOpenAiChatTurn` 里 `openaiApi === "responses"` 时换地址、换请求体、换回复读法（各一行）；400 时多一行 Responses 的参数调整；Chat 路径的报错里提到 /responses 时补一句「去接口类型选 Responses」；5. `testAiConnection` 显示的地址按接口类型；6. `invokeModel` 前面加了 `export`（`pp-motion.mjs` 用）；7. Windows 上停本机 CLI：等 `taskkill /T` 杀完整棵进程再杀外壳（原来同时杀，里面的 claude 找不到了，取消以后还在跑、还在用额度） |
| `vfx-studio/app/index.html` | 1. 引入 `pp/pp.css`；2. 右侧导出区加「导出到引擎」按钮 `#sp-btn-engine`；3. 引入 `pp/engine-export-modal.js`、`pp/model-list.js` |

2026-12-08（不丢东西）：

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/server.mjs` | `PUT /api/fs/file` 加 `?new=1`：新文件，名字有了就加编号；`DELETE /api/fs/entry` 不再直接删，挪进回收站，回答里带 `bin` |
| `vfx-studio/app/main.js` | 新建、从模板新建、复制副本、导入、搬旧工程改用 `ppBin.create`；`onDeleteEntry` 改用 `ppBin.remove`（不再弹框）；都标了 `// PixelPipeline` |
| `vfx-studio/app/main.js` | 浏览器自己的弹框都去掉：起名字用 `ppBin.askName`；删形态、色板、节点库条目改成「撤销」（`ppBin.say`）；删 AI 节点在页面里问（`ppBin.ask`）；关没存完的标签页先存再关 |
| `vfx-studio/app/tabs.js`、`app/sketch-shape-modal.js` | 去掉 `confirm` |
| `vfx-studio/server.mjs` | 挪、改名、删除的错误说中文（「那里已经有…」） |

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
| `vfx-studio/app/main.js`（上游，5 处，都标了 `// PixelPipeline:`） | 1. 引入 `pp/rig-stage.js`；2. 点「播放」：有人物时从动作开头放，声音等特效开始才响（`ppRigStage.rewind`）；3. 主循环里下一帧先问 `ppRigStage.step`，没有人物时返回 null，和原来一样；4. `boot()` 里先调 `ppRigStage.start`，网址带 `pp-key` 就打开那个特效，不带就照旧打开第一个文件；5. 主循环里放声音前先问 `ppRigStage.sound`：关键帧上变快、截过、放几遍的，声音也跟着变，别的返回 null，和原来一样 |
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

## 让别的 AI 来用（MCP，2026-12-08）

约定见 `MCP-接口约定.md`。上游文件没有改。`pp-routes.mjs` 多了 `/api/pp/mcp/`：`guide`、`effect`（读）、`try`（画出来不存）、`save`（新文件，或者改他的、要和读到时一样）、`undo`；活在 `sdk/export/pp-effects.mjs` 里。撤回用的旧文件在 `projects/.mcp-undo/`（最近 20 次）。
写特效模块代码的工具 2026-12-08 下午也开放了（`effect_code`）：`pp-assets.mjs`，走保护进程；`generator.mjs` 为它多导出了几个函数（标了 `PixelPipeline: export`）。

## AI 写的特效代码关起来跑（2026-12-08）

以前 AI 写的模块会在特效服务、导出和他的页面里直接 `import`，能读写他的文件、能用工作台的所有接口。现在只在一个保护进程里跑，别的地方都不跑。没有用到 AI 素材的特效和以前完全一样，不经过它。

**`vfx-studio/ai/pp-sandbox/`（新，都是我们的）**

| 文件 | 干什么 |
|---|---|
| `helper.mjs` | 保护进程。每组模块一个空的世界（`vm`，里面只有语言本身），渲染器启动时从 `sdk/` 读进去，没有第二份。模块只能 `import` 六个 `sdk/core` 文件（`rules.mjs`） |
| `inside.js` | 和模块在同一个世界里的那部分：渲染、声音、自检、记着现在是谁在画 |
| `lock.mjs` | 锁住进程本身：没有 `process`、内置模块、网络、再 `import`；启动时先查这台电脑的 Node 做不做得到 |
| `client.mjs` | 服务这边：启动、时间（预览 3 秒、导出 30 秒）、内存（900 MB）、回来的东西全部重新检查。卡住的说出是哪一个；两次没画完的，改过之前不再画 |
| `studio.mjs` | 素材表（AI 的只有数据，没有代码）、`renderAny`：全是内置的就在这里画，有 AI 的交给保护进程 |
| `routes.mjs` | 页面用的 `GET /api/pp/ai-assets`、`POST /api/pp/ai-draw` |
| `rules.mjs` | 允许的 `import` 写法，给 AI 的提示和保护进程用同一份 |

Node 24 没有「不许上网」的开关，网络是靠空的世界和 `lock.mjs` 挡的；读写文件、开程序、开线程另外有 Node 自己的权限模式挡。Node 太旧做不到时，AI 写的代码一律不跑，页面上说装 Node 24。

| 上游文件（都标了 `PixelPipeline`） | 改了什么 |
|---|---|
| `ai/sandbox-worker.mjs` | 从线程改成一个函数 `checkAsset`，没有 `import`；检查的内容没变 |
| `ai/generator.mjs` | `runSandboxTest` 交给保护进程；`import` 从「找不许的」改成「只认允许的写法」；新素材的名字只能是普通名字，也不能是他已有的（以前模块自己起名 `../../../app/…` 就会写到工作台的程序上）；这台电脑跑不了 AI 代码时，问 AI 之前就说 |
| `server.mjs` | 不再 `import` 模块；每个请求先过 `pp-own-page.mjs`；点开头的文件不给（`projects/.ai-config.json` 里有密钥，以前谁都能取）；模块原文只当文字给；页面加 Content-Security-Policy；网址写坏了不再让服务停掉 |
| `app/main.js`、`app/bake-worker.js`、`app/graph-canvas.js`、`app/sketch-shape-modal.js`、`app/palette-modal.js` | 不再 `import` 模块；用到 AI 素材时向服务要画面（`app/pp/ai-draw.js`），拖动时只要最新的一帧 |

我们的：`sdk/export/node-export.mjs`（`runEngineExport` 现在是 async）、`sdk/export/pp-effects.mjs`、`sdk/cli/engine-export.mjs`、`pp-routes.mjs`、`sdk/core/pp-ai-uses.js`。顺带修好：引擎导出以前会悄悄漏掉 AI 素材。

**谁能用两个工作台的接口**：`pixel/lib/own-page.mjs` 和 `vfx-studio/pp-own-page.mjs`（两份一样，测试会比）。只有自己的页面和本机的程序；别的网页、`null`、别的 Host 一律 403，所有地址都查。唯一的例外：特效页面读像素工作台的 `GET /api/fx/stage`。

测试：`pixel/test/fx-sandbox.test.mjs`（每种逃法一行）、`pixel/test/own-page.test.mjs`。

## 重启、独立窗口（2026-12-08）

约定在 `docs/MCP-接口约定.md` 第 3 节。旁边没有 `pixel/` 文件夹时这些都不起作用，特效工作台和原来一样。

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/server.mjs`（上游，2 处，标了 `// PixelPipeline:`） | 引入 `../../pixel/lib/restart.mjs`（没有就算了）；收到请求先过它，另外答 `/api/pp/info`、`/api/pp/restart`、`/api/pp/page-settings` 和 `/pp-shared/` 下的 5 个共用文件（`fx-play.js`：关键帧上的特效放多快、放哪几张） |
| `vfx-studio/app/index.html`（上游，1 行） | 图标；第一次打开时从原来的浏览器拿小设置（`/pp-shared/first.js`） |
| `vfx-studio/app/pp/restart.js`、`restart.css`（我们的，现在是 `ui/src/pp/stage-restart.ts`、`stage.css`） | 「工作台有更新」那一条；重启前把没存完的存掉，刷新后原来的标签都在 |
| `vfx-studio/app/pp/rig-stage.js`（我们的） | `start()` 里调上面两样 |

## 特效的文件给别的 AI 用（2026-12-08）

| 文件 | 改了什么 |
|---|---|
| `vfx-studio/pp-files.mjs`（我们的，新） | `/api/pp/mcp/files/…`：列出、新建、文件夹、改名、挪、删（进 `projects/.mcp-trash/`）、拿回来、导出到引擎、MP4、曲线形状。只认名字，出不了 `projects/`，从不盖掉同名的 |
| `sdk/export/pp-effects.mjs`（我们的） | 撤回也管挪文件和几个文件一起改；`moveFile`、`allOrNothing`：要么全成要么不动，文件被别的程序占着就说明白（Windows 上先等一会儿再试） |
| `pp-routes.mjs`（我们的） | 上面那些地址 |
| `server.mjs`（上游，1 处，标了 `PixelPipeline`） | 把 `encodeMp4`（`host/core-handlers.mjs`）交给 `pp-routes.mjs`。MP4 要电脑上有 ffmpeg，没有就说没有 |
| `app/pp/follow.js`（我们的，现在是 `ui/src/pp/stage-follow.ts`）、`app/pp/rig-stage.js`（现在是 `stage-rig.ts`） | 页面跟上 AI 的改动：开着的标签跟着改名、挪走、关掉，不会把旧文件又存回来；他没存完的不动 |
