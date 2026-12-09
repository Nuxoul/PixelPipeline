# 更新与 Bug 修复日志 (Changelog)

按时间倒序记录 **Anormal VFX Pix** 的核心缺陷修复、跨平台兼容加固与功能迭代。

---

## 2026-12-08

### V2.9 自由非正方形画布尺寸（全链路 AI 适配、绝不裁边）与专业 PNG 精灵图导出工坊
- **可扩展非正方形逻辑画布 (`vfx-file.js` + `transform.js` + `pipeline.js` + `StageViewport.tsx` + `TransformGizmo.tsx` + `NodeCanvas.tsx`)**：
  - 工程文件 `.vfx.json` 的 `stage` 新增 `width` / `height`（`32..512` 偶数像素自由调节，支持如 `128×384` 超长竖幅、`384×128` 超宽横幅、`64×64` / `256×256` 等任意矩形）；2D 舞台右上角新增「`W×H ▾` 画布尺寸与参考网格」浮层（内置 7 套常用预设、自由输入 `W×H`、`W↔H` 横竖互换、可选「同步缩放现有节点」及 `16px / 32px` 像素标尺网格）。
  - 既有 `128×128` 资产与 60 张参考卡自动居中映射至目标 `W×H` 画布，拖拽/放大（最高 `4.0×`）至整张超长矩形画布时绝不发生 128px 裁边；2D 预览与 `TransformGizmo` 绿框及画布节点缩略图全面按真实 `W×H` 比例适配。
- **AI 生成与沙盒全链路原生 `W×H` 适配 (`part-splitter.mjs` + `context-engine.mjs` + `generator.mjs` + `sandbox-worker.mjs` + `core-handlers.mjs`)**：
  - Stage 1 时空契约规划、Stage 2 并发出码与 5 帧沙盒门禁均动态读取当前工程 `stageSize`，在 `128×384` 等超长竖/横幅画布下原生规划并绘制贯通全画布的高分辨率特效，同时自动持久化 `stageWidth / stageHeight` 到清单。
  - MP4 导出同步支持非正方形 `outWidth × outHeight`（按源画布比例导出，不再强压正方形）。
- **专业 PNG 精灵序列图导出工坊 (`sdk/core/sprite-export.js` + `SpriteExportModal.tsx` + `TopWorkspaceBar.tsx`)**：
  - 新增零依赖精灵图规划与重采样引擎 `sprite-export.js` 及毛玻璃双栏实时预览弹窗：默认 **`不裁边 (保留整画布)`**，支持切换「全帧联合自动裁边 (+留白 0..32px)」与「手动 `X/Y/W/H` 裁边」；支持「按单帧目标 `W×H` / `0.5×–4×` 倍率」或「按总图尺寸反推单帧」；支持「单行横排 / 单列竖排 / 自定义行列网格 (`Cols×Rows`)」、帧间距、2 的幂次贴图对齐 (POT) 以及「像素锐利 (Nearest) / 平滑缩放 (Bilinear)」，左侧实时切换单帧预览与精灵图切割网格总览。
- **发布文档、界面预览与未构建引导优化 (`README.md` + `NOTICE.md` + `CHANGELOG.md` + `server.mjs` + `docs/assets/*`)**：
  - 全面刷新 V2.9 高清界面预览图（主工作台、60 套双轴参考卡画廊、PNG 精灵序列图导出工坊、多曲线造型画板与 3D MC 预览），移除旧版 V1 弹窗截图。
  - 完善第三方开源声明 [NOTICE.md](NOTICE.md)（补齐 `patch-gg/pixelfx` 与 Sprite Fusion 完整 MIT 许可全文、设计灵感致谢与前端构建依赖清单）并修正文档中的相对路径链接。
  - `vfx-studio/server.mjs` 新增前端产物缺失检测：首次克隆未运行 `npm install && npm run build` 时访问 `/app/` 将返回清晰的中文构建指引页，避免裸 404。

---

## 2026-12-07

### V2.8 60 套高工艺 PixelFX 参考卡库、混合像素内核与「创造性 ↔ 相关性」四维滑动条
- **SDK 混合像素内核升级与 `pixelfx-kit.js` 绘元库 (`sdk/core/index-surface.js` + `compositor.js` + `transform.js` + `pixelfx-kit.js`)**：
  - `IndexSurface` 保留 100% 锐利不透明硬像素（`level 1..6`）与 4×4 Bayer 有序抖动（`dot()`），新增 `putOverwrite()`（暗核/黑洞/日蚀镂刻）与色板驱动柔和半透明烟雾通道（`softLevel`/`softAlpha`/`softDisc`/`putSoft`），同步在 `compositor.js` 与 `warpIndexSurface()` 中完整合成与仿射变换。
  - 新增零依赖像素特效高阶绘元库 [pixelfx-kit.js](vfx-studio/sdk/core/pixelfx-kit.js)（移植自 MIT 开源项目 `patch-gg/pixelfx` 与 Sprite Fusion，完整归属见 [NOTICE.md](NOTICE.md)），内置 `drawCrescentSmear`、`generateBolt`/`generateForks`/`drawBolt`、`drawCrystalSpike`、`drawTiltedBand`、`drawSparkle`、`drawFlare8`、`drawPixelSword` 以及确定性物理粒子/碎片系统 `SimParticles` / `SimBits` / `stepDeterministic`，并同步加入 AI 生成代码导入白名单 `ALLOWED_IMPORTS`。
- **60 套 10 大题材高工艺内置 `.vfxcard` 参考卡 (`vfx-studio/sdk/cards/*`)**：
  - 参考 `patch-gg/pixelfx` 全量锻造 **60 套**高工艺白模动态参考卡，覆盖 **10 大题材**（近战斩击 8、剑阵拳劲 4、火焰熔岩 6、爆裂冲击 8、雷电风暴 6、寒冰冰霜 6、奥术星辰 6、圣光治愈 5、暗影虚空 5、水自然科幻 6）与 **4 大生命周期阶段**（起势 12、过程 27、消散 17、完整复合 4），100% 保留原有 14 个旧 `@触发词`（`@剑`、`@月牙`、`@雷落`、`@法阵` 等）并全面重制升级其视觉表现与拓扑锚点；60/60 逐帧视觉审查通过。
  - 升级 `resolveCardsForPrompt()` 为「精确触发词优先匹配」，消除 60 卡规模下短触发词（如 `@剑`）误伤其他含同字卡片的问题。
- **双轴参考图库与 60 卡流畅缓存 (`ReferenceGalleryView.tsx` + `card-store.mjs` + `studio-modules.ts`)**：
  - 参考卡画廊新增 **生命周期（4 阶段）× 题材大类（10 题材）** 联动双轴筛选条、实时交叉计数与资产详情抽屉题材选择器；引入 48 卡有界 LRU 帧缓存与 `IntersectionObserver` 视口懒渲染，60 张动态卡零卡顿。
- **「创造性 ↔ 相关性」四维联动滑动条 (`PromptComposer.tsx` + `context-engine.mjs` + `part-splitter.mjs` + `generator.mjs` + `core-handlers.mjs`)**：
  - 底部毛玻璃 AI 提示词胶囊内置连续滑动条（`0%–100%`，默认 `70%`，`localStorage` 持久化，含 `自由原创 <=34%` / `均衡贴合 35–74%` / `严格复刻 >=75%` 三档状态徽章与 `@` 60 卡全量搜索补全）。
  - 单一滑杆同步调控四大维度：(1) 全通道模型采样温度 `0.85 → 0.15`；(2) Stage 1 拓扑结构锁定 vs 自由拆件指令；(3) Stage 2 参考卡注入深度（`L1` 灵感启示 vs `L2` 完整复刻）与 `REFERENCE_DRIFT` 原语复核重试档位；(4) 未输入 `@卡` 时的隐式自动配卡激进度。实机对比 `寒冰月牙斩 @月牙`（`95%` vs `15%`）效果界限分明。
- **画布元素粒子节点卡片净化 (`NodeCanvas.tsx` + `workbench.css`)**：
  - 移除画布中 `element` 节点卡片内容区左侧的 `44×44` 黑底像素微粒纹理 `<canvas>` 及其离屏 `IndexSurface` 渲染开销，改为纯净双行物理信息槽（`无色物理微粒` + `声学` 与 `上升 / 抖动 / 破碎` 参数），保持卡片高度与连线锚点零位移。
- **修复 AI 生成特效后舞台未第一时间渲染的竞态缺陷 (`bake-worker.ts` + `studio-store.ts` + `PromptComposer.tsx` + `StageViewport.tsx`)**：
  - 根因：`reloadGeneratedManifest()` 与紧随其后的 `mutateActiveFile()` 连续派发两笔后台烘焙，`bake-worker.ts` 并发 `async onmessage` 在 `await syncGeneratedModules()` 完成前提前改写 `cachedGenKey`，导致第二笔携带新节点的烘焙误判跳过热加载并用旧注册表渲染出空白帧，随后第一笔旧图烘焙反超覆盖舞台状态。
  - 修复：将 `bake-worker.ts` 改为严格串行队列 + 最新任务合并（`cachedGenKey` 仅在全部新模块并行热加载并重建 `registry` 后才提交）；`studio-store.ts` 新增单调递增 `latestBakeJobId` 丢弃过期回包、`hotLoadModules` 并发缓存提速与 `reloadGeneratedManifest({ rebake })` 防双烘焙；新建复合特效落地后若处于暂停态自动将播放头切至契约主爆发帧 `impactFrame`，实现生成完成零操作第一时间满帧上屏。

### V2.7 `@参考卡` 强继承改写、部件级定向绑定 (`sourceCardId`)、智能自动连色板与沙箱像素工艺护栏
- **彻底取消 1800 字源码截断 & 部件级定向绑定 (`ai/context-engine.mjs` + `ai/part-splitter.mjs`)**：
  - 将参考卡源码注入上限从 `1800` 字提升至 `8000–9000` 字（14 张内置卡 100% 完整无截断注入），新增 `extractCardExportedHelpers()` 自动提取参考卡具名几何原语（如 `drawPixelSword`、`drawPixelFist`、`drawJaggedBolt`）。
  - 复合契约每个子部件新增 `sourceCardId` 字段，通过 `bindCardsToContractParts()` 按生命周期阶段（起势→前段、过程→主核、消散→后段；单卡则全组继承该卡）定向绑定，Stage 2 仅向每部件注入其绑定的单张完整卡并自动抬升上下文预算至 `7600t`，杜绝多卡串造型与源码截断。
  - 新增 `inferPromptPaletteId()` 按「用户提示词显式颜色 > `@参考卡` `paletteId` > 契约 `paletteId`」确定复合特效目标色板。
- **强继承提示编排与移除无关范例干扰 (`ai/generator.mjs`)**：
  - Stage 2 子部件绑定 `@参考卡` 时自动屏蔽无关内置 `GOLDEN_BODY_REF`（次元斩击），将 `<reference_card_inheritance>` 强继承指令与完整源码置于用户消息高近因权重区，并在第 1 轮自动检测是否复用绑定卡的核心几何原语。
- **14 张参考卡 `topology.json` 节拍全对齐 (`vfx-studio/sdk/cards/*`)**：
  - 全量补齐 14 张卡的 `totalFrames`、`fps`、`anchors`、`beats` 及每部件 `zOrder`、`zone`、`peakFrame`、`isPrimaryAudio`，彻底消除如 `@剑` 巨剑砸地与地环爆发错开 4 帧的脱节问题，并在核心卡源码中补齐 `// @section role:<role>` 分段标记。
- **沙箱像素工艺防退化护栏 (`ai/sandbox-worker.mjs`)**：
  - 新增 3 项像素审美门禁：`CRAFT_NO_DARK_RIM`（必须含 `lv=1` 暗轮廓）、`CRAFT_FLAT_SHADING`（至少 3 阶明暗体积，直接拦截坐标算反导致的单色块）、`CRAFT_OVERBLOWN_WHITE`（禁止 `lv>=5` 占满 >78% 形成死白糊球），前 2 轮带中文诊断自动纠偏重试，第 3 轮温和兜底。
- **画布自动连线 7 阶色板与总帧数自适应 (`PromptComposer.tsx`)**：
  - 新建 AI 复合主体落地画布时自动复用或创建对应 7 阶色板节点并连线至 `palette` 端口，不再默认以黑白灰白模呈现；若契约 `totalFrames` 大于当前工程帧数则自动扩帧防消散尾部被截断。

### V2.6.1 Stage 1「约定时空契约」提速、零冲突规划提示与通道防卡死加固
- **专用轻量 JSON 规划提示与 L1 参考卡蒸馏 (`ai/context-engine.mjs`)**：
  - 新增 `buildContractPlannerSystemPrefix()`，消除 Stage 1 原先复用的 JS-only 系统提示词与 JSON 契约目标之间的指令冲突；`compileGenerationContext()` 新增 `maxCardLevel` 参数，Stage 1 限定 `maxCardLevel: "L1"` 彻底剥离 1800 字参考卡源码块。
- **全通道参数透传、Stage 1 短超时 SLA 与致命错误快速失败 (`ai/generator.mjs`)**：
  - 修复 `callLocalCli()` 路由 `Claude配置直连` 时丢弃 `maxTokensOverride`/`timeoutMs`/`allowContinue` 的缺陷，并在 `callOpenAiCompatible`、`callAnthropicCompatible`、`callLocalCli` 中统一透传 `timeoutMs`、`idleTimeoutMs`、`maxNetTries` 与 `allowContinue`。
  - Stage 1 改为独立短超时预算（快速模式 `25s` / 空闲 `15s` / `maxTokensOverride: 2400`，深度模式 `45s` / 空闲 `25s` / `maxThinkingMs: 18s` / `maxTokensOverride: 6144`，单次尝试不续写），流式进度明确展示「正在接收时空契约」字符数。
  - 新增 `isFatalChannelError()` 故障分流：鉴权失败、断网或 CLI 异常立即中止并清晰提示（不再静默吞错导致误入 Stage 2 重复卡死），普通软超时则显式提示并秒切启发式契约。
- **前端实时计时与实际通道透传 (`PromptComposer.tsx`)**：
  - 生成中状态栏新增旋转指示器、逐秒已耗时计数（`Xs`）与当前实际生效通道名（如 `deepseek-chat (Claude配置直连)`），让等待过程全程透明。
- **后台服务权限恢复与实测验证**：重启外网直连服务后实测连通 `1.9s`、Stage 1 四部件 `llm_blueprint` 契约规划耗时 **4.25s**（`fallback: false`），30/30 单元测试通过。

### V2.6 参考库生命周期分类体系（起势 / 过程 / 消散 / 完整复合）、14 套高工艺像素参考卡与 4 大内置主体特效重写升级
- **特效生命周期分类体系 (`ai/card-store.mjs` + `ai/context-engine.mjs` + `ai/adapters/pixelfx-adapter.mjs` + `studio-modules.ts`)**：
  - 为 `.vfxcard` 规范与画廊体系引入标准生命周期阶段字段 `phase`（`anticipation` 起势 · 蓄力预警 / `process` 过程 · 核心释放 / `dissipation` 消散 · 冲击余韵 / `composite` 完整复合）、`subCategory` 与 `paletteId`，并为既有用户卡与外部导入卡提供自动阶段推断 (`inferCardPhase`) 与导入导出全字段兼容。
  - `context-engine.mjs` 在 L0/L1/L2 参考卡知识蒸馏中自动注入生命周期定位与节拍建议，工作台 `@` 自动补全列表同步展示带颜色编码的阶段标签（如 `起势·拔刀起势`、`消散·烟尘灰烬`）。
- **14 套符合像素游戏审美的生命周期参考卡 (`vfx-studio/sdk/cards/*`)**：
  - **起势 · 蓄力预警 (4)**：升级 `透视符文法阵 (@法阵)`；新增 `坍缩聚气核 (@聚气)`、`拔刀寒芒起势 (@拔刀)`、`落点锁敌预警 (@预警)`。
  - **过程 · 核心释放 (5)**：全面重制升级 `弯月斩击 (@月牙)`、`破空重拳 (@拳)`、`天雷多段劈落 (@雷落)`、`太虚飞剑 (@剑)`；新增 `贯星聚能光束 (@光束)`。
  - **消散 · 冲击余韵 (4)**：升级 `地面气浪波纹 (@气浪)`；新增 `瞬帧十字爆裂 (@受击)`、`炽烬烟浪消散 (@灰烬)`、`裂隙碎晶消散 (@裂隙)`。
  - **完整复合 (1)**：新增三段式示范卡 `猩红交叉绝杀·三段范式 (@三段绝杀)`，完整演示起势聚芒 → 交叉双斩 → 十字碎裂消散节拍。
  - 统一修复全部参考卡 `src/reference.js` 的原生 ES Module 相对路径 (`../../../core/math.js`)，画廊循环渲染器严格按 `sample.durationSec` 归一化完整周期播放并支持实时切换预览色板。
- **原有 4 个基础内置主体像素特效全面重写替换 (`vfx-studio/sdk/assets/bodies/index.js`)**：
  - 保持原有 ID（`dimensional_slash` / `black_hole` / `nuclear_plume` / `hit_burst`）100% 向后兼容所有工程与模板，全部升级为硬核像素游戏特效工艺（`lv=1` 暗边轮廓 anchoring、`surf.addDarkRim(2)`、`poly`/`quadRibbon`/`ring`/`glint` 雕塑剪影、FBM 有机镂空蚀刻、`// @section` 拆件锚点与专属立体声 DSP `audioFx`）：
    - `次元斩击`：拔刀寒芒起势 → 三连高对比非对称锐斩与外弧速度针 → 黑核空间裂隙、跳电细弧、12 枚旋转棱晶与拉链愈合。
    - `黑洞奇点`：16 道旋流引力内吸 + 双极微喷流 + 多普勒增亮倾斜吸积盘与引力透镜双拱 + 奇点针芒坍缩与双层相对论爆环。
    - `核爆蘑菇云`：地心聚爆种子 → 透视地面马赫冲击环 + 中空音障冷凝云圈 → 9 团高对比像素对流蘑菇云（无裁切边界、FBM 空洞蚀刻与 18 颗升腾火星）。
    - `十字受击爆发`：顿帧菱形白闪与暗心反差 + 非对称四翼主星刺与斜角副芒 + FBM 破碎受击环与高速飞溅棱星火花。
- **参考库 UI 与编辑器体验升级 (`ReferenceGalleryView.tsx` + `CardEcosystemModal.tsx` + `workbench.css`)**：
  - 新增毛玻璃双轴筛选栏（生命周期阶段标签 + 来源/搜索筛选）；「全部阶段」视图按 `01 起势 → 02 过程 → 03 消散 → 04 完整复合` 有序分节呈现并标注节拍窗；右侧资产编辑器与「存当前特效」弹窗支持直接调整生命周期阶段、细分类型与 13 套预览色板。

### V2.5 画布自动聚焦、圆角毛玻璃胶囊、浮层左栏零推拉、纯透明 2D 舞台与全仓深度净化
- **画布自动聚焦与新建到达脉冲 (`NodeCanvas.tsx` + `studio-store.ts` + `App.tsx`)**：
  - 新建、AI 生成、复制、拆分节点自动按可见安全区居中聚焦并播放 1.2s 酸橙到达脉冲高亮，切换/打开工程自动居中适配全图；画布右上 HUD 新增一键「自动聚焦」按钮并支持快捷键 `F`。
- **圆角毛玻璃胶囊 AI 对话框 & 右键空白显隐 (`PromptComposer.tsx` + `NodeCanvas.tsx` + `workbench.css`)**：
  - 底部 AI 生成栏重塑为圆角毛玻璃胶囊，空白画布短按右键即可隐藏或唤出（长按右键拖动仍平移画布），隐藏后底部展示极简毛玻璃微胶囊提示；支持 `Esc` 收起与无滚动自动聚焦输入。
- **全局毛玻璃体系 & 浮层左侧菜单栏零推拉 (`tokens.css` + `workbench.css` + `LeftResourceDock.tsx` + `App.tsx`)**：
  - 卡片、对话框、弹窗、菜单、浮层栏与 HUD 全面应用深/浅双主题毛玻璃质感；左侧资源栏改为覆盖在画布左缘的悬浮抽屉，收放零推拉画布且止于底部时间轴上方不遮挡轨道名，画布容器启用 `overflow: clip` 防止输入聚焦偏移。
- **右侧纯透明 2D 舞台预览 (`StageViewport.tsx`)**：
  - 彻底移除稻草人受击靶、教堂/地牢等背景装饰场景与 2D 场景设置菜单，仅保留低对比透明棋盘格底纹与纯净像素特效预览。
- **全仓库约 2.0MB 无用代码与资源净化**：
  - 将 3D MC 渲染器迁至 `vfx-studio/sdk/mc3d/stage-3d.js`，全量删除旧版 V1 `vfx-studio/app/`、`sdk/character/`、`sdk/stage/`、`vfx-canvas/`、`vfx-studio/promo/`、`vfx-studio.zip`、`craft-pixel-vfx-composable.skill`、根目录散落实验脚本及残留死代码。

### V2.4 共享舞台空间契约重构、无色元素粒子、多曲线平滑标注画板、分类密集排布与全局隐藏滚动条
- **时空契约空间对齐重做 (`ai/part-splitter.mjs` + `context-engine.mjs` + `sandbox-worker.mjs` + `generator.mjs` + 6 张参考卡 `topology.json`)**：
  - 升级复合契约为 `coordSpace: "stage_128"` 共享 128x128 绝对舞台坐标系，为每个子部件定义显式 `spatial`（`mode: plane|span|point`、`center`、`from -> to`、`bounds`、`aspectRatio`、`facingDeg`、`contactNote`）并强制生成期 `defaultTransform` 恒等，根除双重位移与地面/法阵双重压扁。
  - `sandbox-worker.mjs` 新增像素级空间硬校验门禁（检测实测像素包围盒与质心偏差、跨距端点到达度，不达标即带数值诊断打回重绘）并回传实测像素质心自动设为子节点 `pivotX/pivotY`。
- **元素粒子去除色阶 (`sdk/assets/elements/index.js` + `mc3d/compiler.js` + `cli/vfx.mjs` + `generator.mjs` + `LeftResourceDock/NodeCanvas/InspectorPanel.tsx`)**：
  - 彻底移除元素资产与 AI 元素模板的 `palette` 色带，前端节点库、画布卡片与检查器全面消除元素色阶条；画布元素节点改为渲染纯白模单色微粒实时缩略图与声学/运动参数。
- **双栏多曲线平滑与独立标注画板 (`SketchShapeModal.tsx` + `workbench.css`)**：
  - 复用 `sdk/core/custom-shape.js` 平滑与几何内核，支持实时防抖自动平滑（四档可调）、单行四工具（手绘 / 贝塞尔 / 椭圆 / 选择）、单曲线独立标注 (`note`)、再顺滑/转贝塞尔/还原原笔微调以及紧凑可拖拽帧窗轨道。
- **分类密集排布与智能落位 (`ui/src/utils/node-layout.js` + `studio-store.ts` + `NodeCanvas/LeftResourceDock/PromptComposer/SketchShapeModal.tsx`)**：
  - `computeDenseAutoLayout()` 按语义分类密集排布并自动折叠空列与居中适配视野；`findSmartNodePosition()` 接管所有新建、AI 生成、复制与拆分节点落位，彻底消除硬编码坐标重叠。
- **全站视觉隐藏滚动条 (`workbench.css`)**：统一隐藏全站原生滚动条轨道，同时完整保留滚轮与触控板流畅滚动功能。

### V2.3 复合主体时空契约 (`vfx-composite-contract/1`)、满并发子部件进度可视化与远端生成模式对齐修复
- **时空有序契约模型 (`ai/part-splitter.mjs` + `sdk/core/vfx-file.js` + `sdk/core/pipeline.js` + `ai/sandbox-worker.mjs`)**：
  - 定义 `vfx-composite-contract/1` 契约，在 Stage 1 统一产出共享锚点（`origin` / `impactPoint` / `groundY` / `axisDeg`）、全局节拍帧（`anticipationFrame` / `impactFrame` / `dissipateFrame`）及每个子部件的 `zOrder`、`zone`、`[frameStart, peakFrame, frameEnd]`、`anchorRef`、`localBox`、`defaultTransform` 与单主核 `isPrimaryAudio` 分配。
  - `compileVfxFile()` 与 `pipeline.js` 新增全图层 `zOrder` 稳定排序及 `fitToWindow` 帧窗归一化时间映射（旧工程零回归）；`sandbox-worker.mjs` 将 `peakU` 纳入 5 帧采样门禁并强制验收峰值爆发像素。
- **默认复合主体落地与并发可视化 (`PromptComposer.tsx` + `InspectorPanel.tsx` + `generator.mjs`)**：
  - AI 生成 `body`（含多部件、单部件回退与画板 AI 生成）默认统一落地为画布上的单个 `composite` 节点并持久化 `data.contract`；生成中通过 `part_status` 事件流展示分部件并发进度胶囊（排队 / 出码字数 / 沙盒 / 重试 / 完成）。
  - 检查器新增时空契约摘要、子部件 `Z` 层级上下微调按钮、局部修改自动透传 `parentContract` 以及「撤销 AI 修改」（`revertGeneratedAsset`）。
- **远端差异全量修复 (`context-engine.mjs` + `generator.mjs` + `SketchShapeModal.tsx`)**：
  - 净化 `context-engine.mjs` 静态前缀（移除未入白名单的 `custom-shape.js` 引用，统一 `addDarkRim(2)`，消除重复规则并注入 `<composite_contract>` 兄弟部件秩序）。
  - `runSurgicalEdit()` 全面接入 `@参考卡` 蒸馏、父契约约束、`resolveModeThinkingFlag` 与 `createDeepThinkingStreamBridge`。
  - 修复 `deep` 模式 Stage 1 推理上限（`2400 -> 6144`）与「基于已思考继续」按思考内容直出契约；Stage 2 并发出码保留 `DEEP QUALITY MODE DIRECTIVE`、`12288` 输出预算与 3 轮重试，主部件仅在最终兜底轮次因 `audioFx` 失败时自动回退物理配方以防丢失核心视觉。
  - 多曲线画板 `SketchShapeModal.tsx` 恢复「AI 沿曲线生成复合主体 / 预设笔触」双模式。

## 2026-12-06

### V2.2 工作台交互革新：去首页 48px 导航轨、动态参考卡画廊、悬停 `+` 无阻力连线、复合节点合并/拆分、真·流式深度思考与集中设置页
- **移除首页与新增 48px 左侧导航轨 (`ActivityRail.tsx`)**：启动直入工作台并自动打开工程，左侧导航轨清晰分流 **工作台 / 参考卡画廊 / 设置** 三个单页模块，并新增哑光深色 / 极简浅色双主题持久化切换。
- **无阻力画布连线与复合节点引擎 (`NodeCanvas.tsx` + `sdk/core/vfx-file.js` + `transform.js` + `pipeline.js`)**：
  - 悬停任意输出节点右侧显现圆形 `+` 手柄，拖到目标节点任意区域自动识别合法端口并吸附至左侧统一输入断点，目标节点下方显示可点击跳转/一键 `×` 断开的彩色依赖胶囊。
  - 画布空白区域左键拖拉启用框选（平移调整为中键 / 空格+左键 / 右键拖空白），右键多选主体支持 **合并为复合节点 (`composite`)**，支持父子变换合成、外部色板/元素/特性统一广播、子部件独立检查器编辑与右键 **拆分为独立节点**。
- **左侧恢复工程右键菜单与 V1 完整正交节点库 (`LeftResourceDock.tsx`)**：工程树恢复右键新建/重命名/复制/路径复制/删除及拖拽归类；节点库完整回归形态对象（含多曲线画板）、动态修饰（预设特性编辑与 AI 修改）、元素粒子与 7 阶色板四层管理。
- **单页动态参考卡画廊 (`ReferenceGalleryView.tsx` + `sdk/core/index-surface.js`)**：每张参考卡按需实时循环播放 `128×128` 像素特效动画；补齐 `IndexSurface.disc()` 与厚线 `line()` 兼容确保 6 套内置原型卡与用户保存的自定义主体卡全部清晰预览；支持编辑名称/`@触发词`/标签/摘要/CoT/源码、导出 `.vfxcard.json` 与一键 `@引用`。
- **三模式富文本 `@` 高亮输入框与真·快/深思考分流 (`PromptComposer.tsx` + `ai/generator.mjs`)**：新增 **创建主体 / 特性 / 元素** 三模式切换、`@` 引用变色标注与随文本增长自动加宽增高的多行输入框；修复 `generator.mjs` 此前多部件蓝图阶段强制禁思考的缺陷，严格保证 **快速模式零思考**、**深度模式实时流式思考**（兼容原生 reasoning 与标准对话 `<thinking>` 流式解析）并自动展开思考记录抽屉。
- **单页设置中心 (`SettingsView.tsx` + `host/core-handlers.mjs`)**：整合外观主题、自定义本地磁盘导出目录（`POST /api/export/save-local` 直接落盘）以及完整 V1 规格的 AI 通道配置（自动检测本机 `claude` / `codex` / `gemini` CLI 与 `~/.claude/settings.json` 直连通道、OpenAI/Anthropic 快捷预设、Codex HTTP/SSE provider 与一键连通测试）。

### V2.0 架构全面升级：哑光双模工作台、多部件空间变换、`.vfxcard` 生态、上下文编译、`earshot` 物理音效与 Electron 桌面端
- **工程化架构解耦 (`host/` + `ui/` + `electron/`)**：保持 `vfx-studio/sdk/` 100% 零外部 npm 依赖纯 ESM 的前提下，抽出运行时无关 `StudioHostBridge` 与 `createStudioHostHandlers()`（`server.mjs` 与 `electron/main.ts` 共享同一套工程管理、AI 生成、`.vfxcard`、导出与音效后端逻辑）。
- **全新 React 19 + TypeScript + Zustand 哑光工作台**：严格隔离 `2D 像素` 与 `3D MC` 顶层模式（2D 下隐藏一切 MC 专属节点与导出按钮）；卡片收敛为 `188px` 极简骨架，右侧集中参数检查器与 `#9EFF00` 舞台交互变换手柄（支持平移 / 非等比压扁拉伸 / 自由旋转 / 镜像），底部集成多部件独立时间轴与独奏控制，后台 `bake-worker` 按需渲染（静态零空转）并内置自定义 7 阶色板、贝塞尔曲线与多曲线草图 React 弹窗。
- **性能与统一像素仿射变换内核**：`vfx-studio/sdk/core/transform.js` 与 `index-surface.js` / `pipeline.js` 实现逆向仿射像素映射（同步旋转流场向量并重修外层暗描边）、脏矩形 AABB 局部扫描与 FNV-1a 帧缓存，显著提升烘培帧率。
- **`.vfxcard` 本地生态 + `patch-gg/pixelfx` API-Firewall 适配器**：内置 6 张原型母卡（`@剑`、`@拳`、`@气浪`、`@雷落`、`@法阵`、`@月牙`），支持选区一键沉淀为卡片、便携 `.vfxcard.json` 导出导入、创作者 Markdown 片段解析入卡，以及外部 `pixelfx` 源码通过 API-Firewall 安全转译入卡。
- **上下文编译器与两阶段并行生成 (`context-engine.mjs` + `part-splitter.mjs`)**：基于固定 KV-Cache 静态前缀、Priompt 4200 tokens 优先级预算与 L2->L1->L0 渐进蒸馏按 `@卡片` 注入风格知识；文生 `body` 升级为「Stage-1 蓝图 -> Stage-2 `Promise.all` 多部件并行生成」，同步保留「立即出代码 / 基于已思考继续生成」，支持单体 `@section` 一键拆件与分部件局部 AI 修改。
- **双轨 `earshot` 物理音效引擎与 `sfxCheck` 质检闭环**：新增 `sdk/audio/recipe-forge.js`（12 套零依赖物理预设、模态谐振器、介电电弧爆裂、颗粒碎屑、Shepard 扫频、4x4 Hadamard FDN 混响与磁带软饱和）与 `sdk/audio/sfx-critic.js` 确定性打分（RMS/削波/过零率/音画峰值对齐度），全链路集成 `sandbox-worker.mjs` 与 `earshot-bridge.mjs`（支持逆向波形拟合 + 可选本机 `earshot` CLI）。
- **Electron 桌面端打包就绪**：新增 `electron-vite` 主进程 (`vfx-studio/electron/main.ts`)、预加载桥 (`preload.ts`)、`vfx-asset://` 零端口模块协议与 `electron-builder.yml` 多平台配置。

## 2026-12-05

### 20:20 — 合入 PR #2（Codex 自定义 Provider HTTP/SSE 兼容）并完成校验与重试边界加固
- **新增（PR #2 by [@ZYM-GAME](https://github.com/ZYM-GAME)）**：在「AI 配置 → 本机 CLI → Codex」中新增可选的 **Codex HTTP/SSE 自定义 provider**（`codexHttpProvider`）；当自定义 WebSocket provider 断流重连超时时，工作室仅在单次 `codex exec` 调用中注入 `-c model_providers.<id>.supports_websockets=false` 改走 HTTP/SSE，不改动用户本机 `~/.codex/config.toml`。同步在 Codex 超时检测到 `stream disconnected` / `sampling_error=request timed out` 时展示明确中文排查指引，并修正 `testAiConnection()` 中 Codex 回显模型为 `"default"`。
- **加固**：`vfx-studio/ai/generator.mjs` 为 `parseCodexHttpProvider()` 的非法 ID 校验错误补充 `status = 400` 与 `nonRetryable = true`；在 `saveAiConfig()` 中确保切换保存 `claude` / `OpenAI` / `Anthropic` 等非 Codex 通道时不被隐藏输入框的残留非法值拦截；对未配置 `codexHttpProvider` 且命中 Codex 流断连超时的请求标记 `nonRetryable = true`，避免外层重复 3 轮 150s 等待。
- **文档**：更新 `README.md` 最新更新说明、Codex 提示块与贡献者表（新增 **[@ZYM-GAME](https://github.com/ZYM-GAME)**）。

## 2026-12-04

### 23:34 — 打破 AI 生成黑盒：可展开实时详情抽屉、手动切入出代码、思考草稿接续与 Claude 配置直连
- **新增**：`vfx-studio/app/ai-trace-panel.js` 并在右键文生弹窗（`gen-popover.js`）与多曲线画板弹窗（`sketch-shape-modal.js`）全量接入可展开「详情 ▾」实时抽屉，支持在生成中及结束后随时查看实时滚动的 **思考过程**、**生成代码**、**阶段日志（含耗时与重试原因）** 并一键复制，且展开时自动约束弹窗留在视口内。
- **新增**：思考阶段实时接管与断点续跑机制：
  - 后端 `/api/generate` 首帧下发 `meta.jobId`，新增 `POST /api/generate/handoff` 实时接管接口；思考进行中前端状态条出现「立即出代码」按钮，点击即可立刻保留已有思路并切入禁思考代码直出轮次，无需被动等待。
  - 无论手动取消、超时还是沙箱重试失败，前后端都会保留本次已捕获的思考方案（`resumeDraft`），状态条自动展示「基于已思考继续生成」按钮，且详情抽屉内的思考方案支持直接查看与微调后再跳过思考直出代码。
- **修复**：`vfx-studio/ai/generator.mjs` 将 `readClaudeDirectChannel()` 从仅限 DeepSeek 扩展至 `~/.claude/settings.json` 中配置的任意第三方 Anthropic 兼容端点（如 `https://api.minimax.cn/anthropic`，自动剥离 Claude Code 的 `[1M]`/`[200k]` 后缀并明确标注为 `模型名 (Claude配置直连)`），解决选用 `本机 CLI (claude)` 通道时绕过思考预算与接力保护导致 `150s` 硬超时强杀的问题；同时将原生 `claude CLI` 升级为 `--output-format stream-json --verbose --include-partial-messages` 实时流式解析（不兼容旧版自动回退 `text`）。
- **优化**：收紧慢推理模型的自动思考接力阈值（深度模式 `5500 字符 / 55s`，快速模式 `2400 字符 / 25s`），并修复 Node 24 下中止流读取时 `reader.cancel()` 返回已拒绝 Promise 的潜在未捕获异常。

### 22:42 — 修复 Anthropic 兼容通道无止境思考卡顿，新增「零浪费思考接力」与预算控制
- **修复**：`vfx-studio/ai/generator.mjs` 为 Anthropic 兼容通道补齐 `thinking` 思考预算控制：快速模式、连通性测试与思考接力轮次自动下发 `thinking: { type: "disabled" }`；深度模式针对推理模型下发 `thinking: { type: "enabled", budget_tokens: 2048 }`（自动满足 `max_tokens > budget_tokens` 并按 Anthropic 规范省略 `temperature`），遇到不兼容中转站返回 `HTTP 400` 时自动解析上下限或剔除 `thinking` 字段无缝重试。
- **修复**：扩展 `isReasoningModelName()`，将 `MiniMax-M2/M4`（`minimax-m\d`）与 `Kimi-K2` 纳入推理模型识别。
- **新增**：OpenAI 与 Anthropic 兼容通道全链路实装「零浪费思考接力（Thinking-to-Code Handoff）」与超时内容抢救机制：当模型纯思考超长（深度模式约 7000 字符 / 75s，快速模式约 3500 字符 / 35s）、思考耗尽 `max_tokens` 或流式超时断连时，不再直接取消并丢弃已等待的推理过程，而是保留已生成的思考笔记（`<finalized_design_notes>`）自动切入禁思考代码直出轮次（若已收到部分代码则自动断点续写），并在前端进度条实时提示「已保留思考方案，正在直接生成代码」。
- **修复**：`singleAnthropicTurn` 与 `singleOpenAiChatTurn` 不再在内层网络重试循环中对单轮总超时（`AbortError`）或流式空闲超时静默重复 3 次（此前会将单轮 240s 放大为 500s–720s 假死），同时将单轮默认上限收敛至 `150s`。

### 16:03 — 修复 Windows 端口 EACCES 启动失败、Claude CLI 证书警告刷屏与 AI 弹窗撑爆
- **修复**：`vfx-studio/server.mjs` 新增 `listenWithFallback()` 自动端口顺延机制；当默认端口 `4180` 遇到 Windows Hyper-V / WSL2 / Docker 排除端口段报错（`EACCES`）或端口占用（`EADDRINUSE`）时，不再直接崩溃，而是自动跨段切换至可用端口（`4181/4182 → 14180+ → 18080+ → 24180 → 随机空闲端口`）并打印实际访问地址。
- **增强**：`vfx-studio/sdk/cli/doctor.mjs`（同步更新 `.agents/skills/craft-pixel-vfx-composable/sdk/cli/doctor.mjs`）显式识别端口 `EACCES` 保留状态并给出 Windows 专项提示。
- **修复**：`vfx-studio/ai/generator.mjs` 新增 `formatCliFailureMessage()`，自动折叠去重 Claude Code CLI 因 `NODE_EXTRA_CA_CERTS` 输出的重复自签证书警告、保留真正导致退出的错误行并附带中文排查引导，同时对任意超长 `stderr` 进行头尾截断。
- **修复**：`vfx-studio/app/styles.css` 为 `.aic-dialog`（`max-height: min(88vh, 720px)`）、`.aic-body`、`.aic-probe-meta`（`max-height: 150px`）与 `.gp-status-text` 补齐最大高度与内部滚动限制，杜绝超长报错将弹窗顶部/底部操作栏顶出屏幕外。

### 15:18 — 新增旗舰 2D 与 MC 3D 展示动图、修复 3D 节点样式与缺失导入、标明贡献者
- **修复**：`vfx-studio/sdk/mc3d/mesh-builder.js` 补齐 `BEAM_DEFAULTS` 与 `EMITTER_DEFAULTS` 导入，修复打开含 `beam` / `emitter` 层的 3D 模板（如 `mc3d_hex_aegis_beam.vfx.json`）时报错的问题。
- **修复**：`vfx-studio/app/styles.css` 补齐 `.gnode-mc_shader`（`252px`）与 `.gnode-mc_postfx`（`238px`）节点卡片宽度定义，修复 MC 3D 节点标题中文竖排折行问题。
- **新增**：生成并收录 6 套全新展示动图与 1 张 3D 工作室全界面截图至 `docs/assets/`（旗舰 2D：`celestial_sword_array.gif` / `heavenly_thunder_dragon.gif` / `singularity_eclipse.gif`；MC 3D WebGL1 实时录制：`mc3d_molten_slash.gif` / `mc3d_ink_gold_crescent.gif` / `mc3d_hex_aegis_beam.gif` + `studio_mc3d_preview.png`）。
- **文档**：在 `README.md` 新增「最新更新说明 (What's New)」与「贡献者 (Contributors)」专栏，标明核心作者 **[@AlanUncommon](https://github.com/AlanUncommon)** 与 PR #1 贡献者 **[@Moki-fit](https://github.com/Moki-fit)**。

### 15:05 — 合入 PR #1（Minecraft 2D/3D 桥接管线）并完成体验与安全加固
- **新增（PR #1 by [@Moki-fit](https://github.com/Moki-fit)）**：集成我的世界（NetEase / 基岩版）2D 翻转书粒子导出（`vfx.mjs mc`）与 3D 参数化网格 + ES100/ES300 GLSL + 5-Pass 深度后处理 + Python 2.7 ModSDK 导出管线（`vfx.mjs mc3d` 与 Studio `3D MC` WebGL1 实时预览），同时同步保留特性分支 `feat/minecraft-bridge`。
- **修复**：将 VFX Studio 默认预览舞台恢复为 **2D 像素** 视图，仅在打开 `pipeline: "mc3d"` 模板或手动切换 `3D MC` 时惰性初始化 WebGL1 渲染器并展示「导出 MC 3D (RP+BP)」按钮；若浏览器不支持 WebGL1 则自动回退至 2D 像素预览并给出提示。
- **修复**：加固 `POST /api/export/mc3d`，改为统一使用跨平台 `isSubPath()` 校验导出路径边界，并通过 `buildServerRegistry()` 动态加载用户自定义色板与 AI 生成资产，避免导出 AI 新主体时缺失资产。
- **清理**：脱敏 `vfx-studio/docs/minecraft-bridge.md`、`SKILL.md` 及相关注释中的私有本机磁盘路径与外部工程名称。
- **新增**：在 `README.md` 底部添加社区微信交流群二维码展示区。

---

## 2026-12-03

### 15:55 — 沙箱视觉质量门禁、一键取消与多厂商快速思考加速
- **增强**：`vfx-studio/ai/sandbox-worker.mjs` 将主体沙箱验收从 3 帧升级为 5 关键帧（实测耗时 ~26ms），新增峰值轮廓面积（`>= 220px`）、高光对比度（`lv >= 5 >= 24px`）、动画跨度（有效帧 `>= 2/5` 且帧差 `>= 40px`）与画布越界质心检测，拦截残缺或隐身输出并自动回喂重画。
- **新增**：打通前端至上游 API / CLI 子进程 / 沙箱 Worker 的全链路 `AbortSignal` 级联取消。右键文生特效弹窗（`gen-popover.js`）与多曲线画板（`sketch-shape-modal.js`）在生成中自动展示「取消」按钮；服务端 `server.mjs` 监听 `res.on("close")` 在客户端取消或刷新时立即中止上游请求与子进程（含 Windows `taskkill /T /F`）。
- **优化**：`vfx-studio/ai/generator.mjs` 快速模式思考控制扩展至多厂商模型：DeepSeek / 智谱 `GLM-4.5+` 自动下发 `thinking: { type: "disabled" }`、`Qwen3` 下发 `enable_thinking: false`、`o3/o4/gpt-5/Gemini-2.5+` 下发 `reasoning_effort: "low"`，不兼容中转站遇到 `HTTP 400` 时自动剔除字段无缝重试。

### 15:38 — 修复 DeepSeek Flash 慢响应与生成质量回退
- **修复**：`deepseek-flash` 默认启用思考链且思考 token 计入 `max_tokens`，此前未将其纳入思考模型识别且 `max_tokens` 限制过低导致频繁触发截断续写；已将 `deepseek-flash` / `deepseek-v3.2` 纳入推理模型列表，深度模式开放 `max_tokens: 32768`，快速模式自动下发 `thinking: { type: "disabled" }`（实测单次生成从 50s+ 降至 12.9s，首字节 1.4s）。
- **修复**：移除快速模式中过度压缩代码行数（65–120 行）的提示约束，避免模型偷工减料或写出错误侵蚀闭包导致主斩击层隐身；强化具象主体（巨剑、龙、爪痕、法阵等）解剖轮廓与明暗层次雕刻规范。

### 15:27 — 修复前端「一直跑沙箱」假进度显示
- **修复**：原 `gen-popover.js` 与 `sketch-shape-modal.js` 使用固定 12 秒硬切换文案的定时器，导致模型思考/生成/重试阶段被误显示为「正在沙箱实跑 3 帧验收」。
- **新增**：`POST /api/generate` 支持 `application/x-ndjson` 实时阶段事件流，前端实时展示「等待模型响应 / 思考字数 / 正在接收代码字数 / 静态安全扫描 / 沙箱验收 / 自动重试原因」，完成后在提示条展示模型与沙箱真实耗时拆分。

### 15:15 — 统一 AI 通道配置弹窗、Anthropic 兼容协议与连通性测试
- **新增**：顶部工具栏新增常驻「AI 配置」按钮（带就绪状态圆点与当前通道标签），统一收口顶部、右键文生弹窗与多曲线画板的 AI 配置入口（`vfx-studio/app/ai-config-modal.js`）。
- **新增**：完整支持 **Anthropic 兼容 Messages API**（`POST /v1/messages`、`x-api-key` + `anthropic-version`、中转站 `Authorization: Bearer` 自动兜底、SSE 流式解析、`stop_reason: max_tokens` 自动续写与 `HTTP 400` 参数自适应），并与 OpenAI 兼容配置独立持久化存储。
- **新增**：自动检测本机可用 `claude` / `codex` / `gemini` CLI 与可执行路径，支持界面内一键「重新检测」与「测试连通性」（`POST /api/ai/test`，无需先保存即可验证草稿配置并显示真实延迟与回复）。

### 14:52 — 补齐 ESM 配置与跨平台环境检测/自动适配命令行
- **修复**：新增根目录 `package.json`（声明 `"type": "module"`，零第三方依赖），修复 Windows/Linux 在 Node 20 LTS 下导入 `.js` 报 `SyntaxError: Cannot use import statement outside a module` 的问题，并消除 Node 24 启动告警。
- **新增**：`.gitattributes` 统一源码为 LF 换行、媒体资源为 `binary`，避免 Windows Git `autocrlf` 引发换行差异。
- **新增**：零依赖环境检测与自动适配命令行 `vfx-studio/sdk/cli/doctor.mjs`（支持 `npm run doctor` / `npm run setup` / `--install-cli=<name>` / `--json`），覆盖 Node 版本、ESM 声明、目录权限、资产与 Sub-Skill 完整性、`ffmpeg` 自动安装与编码器探测、AI 通道与端口检测；服务端同步复用 Windows WinGet / Scoop / Chocolatey 默认 `ffmpeg` 寻路。

### 14:32 — OpenAI 兼容 API 流式保活、截断自动续写与健壮性加固
- **修复**：解决使用 OpenAI 兼容 API 时频繁出现输出截断与 `Failed to fetch` 断连的问题。
- **改造**：`callOpenAiCompatible` 全面升级为 **SSE 流式传输（`stream: true`）+ 90s 单块空闲超时 + JSON 自动回退**；新增 `finish_reason === "length"` 最多 2 轮去重续写、`HTTP 400` 参数自动协商（`max_completion_tokens` / `max_tokens` 上限 / `temperature` / `stream`）、`401/402/403/404` 快速失败与 `408/429/5xx` 退避重试，外层生成与局部编辑循环全量接管重试容错。
- **改造**：`server.mjs` 关闭 Node 默认 5 分钟 `requestTimeout` 并为 `/api/generate` 增加 10s 心跳保活，避免浏览器与本地服务间长连接超时断开。

### 14:00 — Windows 跨平台路径、CLI 探测与 MP4 导出兼容修复
- **修复**：`vfx-studio/sdk/cli/vfx.mjs` 将 `new URL(import.meta.url).pathname` 改为 `fileURLToPath(import.meta.url)`，彻底修复 Windows 下拼出重复盘符 `C:\C:\...` 导致 `validate` / `render` 报错的问题；同步加固导出文件名非法字符过滤与 `preview` 静态路径越界校验。
- **修复**：`vfx-studio/ai/generator.mjs` 本机 CLI 探测在 Windows 下改用 `where` 并按 `.exe > .cmd > .bat > .com` 优先挑选可执行文件；`callLocalCli` 适配 Windows `.cmd` 的 `shell: true`、`windowsHide: true`、`claude --tools ""` 空参数转义、`gemini` 改走 `stdin` 防命令行截断，以及超时 `taskkill /T /F` 清理子进程树。
- **修复**：`vfx-studio/server.mjs` 修复 Windows 盘符大小写导致 `isMain` 判定失败静默退出的问题；非 macOS 系统导出 MP4 自动从 `hevc_videotoolbox` 回退至 `libx264` 高清编码并提示前端；路径越界判定统一改为 `path.relative`，原子写文件增加 Windows 占锁兜底。

---

## 2026-12-02

### 旗舰 Boss 级白模主体与元素/修饰粒子升级
- **新增**：`vfx-studio/sdk/assets/bodies/flagships.js` 新增 5 套 Boss 级白模主体（`celestial_sword_array` 太虚万剑归宗、`heavenly_thunder_dragon` 九霄雷龙降世、`dragon_flame_cleave` / `dragon_flame_cleave_pro` 赤莲龙炎破、`singularity_eclipse` 奇点蚀日）及配套程序化 DSP 音效。
- **优化**：升级元素粒子（`ice` / `thunder` / `venom` / `void` / `holy`）与动态修饰（`edge_crackle` / `shock_rings` / `cross_flare`）的视觉密度与高光层次。
