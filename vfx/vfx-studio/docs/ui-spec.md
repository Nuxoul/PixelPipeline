# Anormal VFX Studio V2 — UI 与生态工程规范（UI & Architecture Spec）

- **Figma 原生规范文档**：`https://www.figma.com/spec/1DRuUB2j23UfK0zbnKw35K`
- **参考视觉源稿**：SquareUp Dark Theme（`https://www.figma.com/design/a72pflPbFJsQwz1vTvK51s/...?node-id=3-53`）
- **适用范围**：Web Studio 浏览器工作台 & Electron 桌面端客户端（`vfx-studio/ui` + `vfx-studio/host` + `vfx-studio/sdk`）

---

## 1. 视觉设计令牌（Design Tokens）

彻底摒弃高开销的全局毛玻璃与模糊层（`backdrop-filter`），严格收敛至建筑感哑光暗黑系统，兼顾高对比辨识度与 60fps 实时响应：

| 语义角色 | CSS 变量 | 精确色值 / 参数 | 规范说明 |
| :--- | :--- | :--- | :--- |
| 画布基底 | `--bg-canvas` | `#141414` + `24px` 微点阵 `#222222` | 节点画布与预览舞台底层背景 |
| 工作室主底板 | `--bg-surface-1` | `#191919`（`Grey/10`） | 顶栏、左侧资源坞、检查器、底部时间轴底色 |
| 卡片与表单容器 | `--bg-surface-2` | `#242424` ~ `#262626`（`Grey/15`） | 极简画布节点、参考卡片、输入框、次要按钮 |
| 悬停与分段激活态 | `--bg-surface-3` | `#333333`（`Grey/20`） | 激活标签页、悬停行、次按钮悬停态 |
| 建筑网格描边 | `--border-subtle` / `--border-strong` | `1px solid #262626` / `#2E2E2E` | 全工作台 `1px` 严丝合缝硬分割线，零多余阴影 |
| 主强调色（Brand Accent） | `--accent-lime` / `--accent-lime-hover` | `#9EFF00`（`Green/50`）/ `#B1FF33` | 主生成 CTA（深字 `#191919`）、播放头指示线、Gizmo 选框、活跃焦点 |
| 图标角向微光底框 | `--badge-glow` | `linear-gradient(229deg, rgba(158,255,0,0.18) 0%, rgba(158,255,0,0) 60%), #242424` | 节点分类徽标、`.vfxcard` 卡片角标容器 |
| 语义状态色 | `--danger` / `--warn` / `--ok` | `#E56B6F` / `#E5B567` / `#86D3B2` | 报错、警告与校验通过提示 |
| 字体与等宽排印 | `--font-ui` / `--font-mono` | `Barlow, Inter, PingFang SC` / `JetBrains Mono, SF Mono` | 帧号、参数、Transform 坐标开启 `font-variant-numeric: tabular-nums` |

---

## 2. 工作台四区拓扑与 2D / 3D 顶层隔离

1. **顶层空间切换栏（44px）**：
   - 左侧：品牌立方徽标 + 顶层工作空间切换开关（`2D 像素` / `3D MC`）。
   - 中间：多文件标签栏（支持切换、未保存圆点、关闭）。
   - 右侧：撤销 / 重做、保存、白模审视、导入 / 导出、AI 通道状态胶囊。
2. **2D 与 3D 绝对隔离契约**：
   - 处于 `2D 像素` 模式时：左侧节点库仅显示四层像素节点（形态部件、动态修饰、元素粒子、7 阶色板），节点卡片不暴露 `shader` 端口，右侧仅渲染 2D 舞台与 PNG/WAV/MP4 导出。
   - 切换至 `3D MC` 模式时：按需挂载 WebGL1 `Stage3D`、MC 网格着色器/后处理节点与 `RP+BP` 导出。
3. **极简画布节点 vs 独立检查器（Inspector）**：
   - 画布节点宽度收窄为 `188px`，仅保留：角向微光类型图标 + 名称 + 显隐按钮 + `64×64` 预览缩略图（或 7 阶色带）+ 左右输入输出端口圆点。
   - 一切复杂数值滑条、曲线编辑器入口、`x / y / scaleX / scaleY / rotationDeg / pivot` 精准调节、声学配方、以及「单部件 AI 局部编辑 / 旧特效一键拆件」全部集中于右侧下方 Inspector。
4. **舞台直接变换手柄（Stage Transform Gizmo）**：
   - 选中任意图层或子部件时，2D 舞台叠加 `#9EFF00` 交互变换框，支持：框内拖拽平移、四角等比缩放、四边中点非等比拉扁/拉宽（`scaleX` / `scaleY`）、顶部旋转柄（带 `15°` Shift 吸附）、以及轴心点定位。
5. **底部可折叠多轨时间轴（180px）**：
   - 每个独立子部件占据一条时间轨道，支持左右边缘拖拽调整 `frameStart..frameEnd`、峰值帧菱形指示、单轨隐藏/独奏，底部同步对齐音频波形。

---

## 3. 性能铁律（Performance Budgets）

- **静止零空转**：暂停且无舞台/节点交互时完全休眠 `requestAnimationFrame`（CPU 占用 `< 1%`）。
- **交互 60fps 响应**：滑条、Gizmo 或时间轴拖拽期间仅渲染单帧 `renderSingleFramePreview`（目标 `< 3ms`），绝不在主线程同步执行整段多帧加音频烘焙。
- **局部包围盒计算**：`IndexSurface.computeFields` 仅在非零像素脏矩形外扩 `maxDist` 范围内做 BFS 传播。
- **零布局抖动连线**：节点拖拽期间依据节点世界坐标 + 端口局部偏移常量直接计算 SVG 贝塞尔路径，禁止在 `pointermove` 循环中调用 `getBoundingClientRect()`。

---

## 4. `.vfxcard` 生态卡片与并行上下文工程规范

- **卡包结构**：`manifest.json`（L0 元数据与 `@` 触发词）+ `design-cot.md`（L1 造型与节奏思维链）+ `topology.json`（多部件拆件拓扑）+ `src/*.js`（带 `// @section` 的纯净源码切片）+ `audio-recipe.json` + `preview.gif`。
- **外部库防污染**：`pixelfx` 适配器抽取算法与时空节奏后，写入隔离参考区块与 API 映射对照，严禁生成结果中混入外部运行时 API。
- **两阶段并行生成**：输入 `@剑 @气浪` 等提示词时，`2–4s` 先吐出分镜拆件蓝图 JSON 预览多部件构图，随后对各轻量定制部件并发流式生成并先完先亮屏。

---

## 5. 双轨声学与双端桥接规范

- **音频质检门禁**：所有生成的声学片段必须经过 `auditRenderedAudio()` 检测，确保无削波（True Peak `<= -0.2 dBFS`）、无首尾咔哒声、无直流偏置、无异常高频啸叫与无意义塑料扫频。
- **双端 `HostBridge`**：前端 UI 与导出逻辑不直接出现写死的 `fetch("/api/...")` 或节点 `fs`，统一走 `HostBridge`（Web 走 `server.mjs` HTTP，桌面端走 Electron IPC 与 `vfx-asset://` 协议）。
