**[English](README_EN.md)** | 简体中文

# Anormal VFX Pix — 白模四层可组合像素特效引擎与 AI 锻造工作室

核心渲染与音效 SDK **零运行时外部依赖、纯 ES Module** 的程序化像素游戏特效（Pixel VFX）与同步程序化音效（DSP SFX）创作系统。  
采用**「色板 → 元素粒子 → 动态修饰 → 形态对象」**正交四层白模架构，配套 **VFX Studio V2.9** 哑光毛玻璃可视化节点工作台（Web + Electron 桌面端）、**60 套** PixelFX 动态参考卡画廊、自由非正方形画布与专业 PNG 精灵图导出工坊、多曲线/可旋转椭圆分镜画板、时空契约复合 AI 锻造管线，以及 **Minecraft（NetEase / 基岩版）2D/3D 导出与 WebGL1 实时预览管线**。

---

## VFX Studio V2.9 界面预览 (UI Showcase)

### 哑光毛玻璃节点工作台（2D 像素模式 · `@参考卡` 与四维相关性滑动条）

左侧 48px 导航轨直达工作台 / 参考卡画廊 / 设置；画布支持左键框选、悬停 `+` 无阻力连线、复合节点合并/拆分与快捷键 `F` 自动聚焦；右侧纯透明 2D 舞台提供 `32..512` 自由 `W×H` 画布尺寸调节与 `#9EFF00` 实时仿射变换手柄；底部毛玻璃胶囊集成三模式提示框、`@参考卡` 实时高亮及 **「创造性 ↔ 相关性」** 四维联动滑动条：

![VFX Studio V2.9 Workbench](docs/assets/studio_canvas.png)

### 60 套 PixelFX 生命周期 × 题材双轴动态参考卡画廊

参考 MIT 开源项目 `patch-gg/pixelfx` 与 Sprite Fusion 全面锻造 **60 套**高工艺白模动态参考卡，按 **4 大生命周期阶段（起势 / 过程 / 消散 / 完整复合）× 10 大战斗题材** 联动筛选，所有卡片实时循环演示像素动画，支持右侧详情编辑、色板切换、自定义存卡及一键 `@引用到工作台`：

![60-Card Dual-Axis Reference Gallery](docs/assets/reference_gallery.png)

### 专业 PNG 精灵序列图导出工坊（自由分辨率与行列网格）

面向不同游戏引擎对贴图分辨率、帧裁切与排布规格的差异化需求，提供双栏实时预览导出工坊：支持 **不裁边 / 全帧联合自动裁边(+留白) / 手动裁边**、**按单帧 `W×H` / 倍率或按总图尺寸反推**、**单行横排 / 单列竖排 / 自定义行列网格 (`Cols×Rows`)**、帧间距、**2 的幂次贴图对齐 (POT)** 以及 **像素锐利 (Nearest) / 平滑缩放 (Bilinear)**：

![PNG Sprite Sheet Export Studio](docs/assets/sprite_export_studio.png)

### 多曲线 & 可旋转椭圆分镜画板

自由手绘自动平滑拟合（4 档平滑强度）、钢笔贝塞尔、可旋转圆/椭圆范围工具与单曲线独立备注，搭配错峰帧窗轨道，支持 **「AI 沿曲线生成复合主体」** 与 **「预设笔触」** 双模式：

![Multi-Curve Sketch Studio](docs/assets/sketch_studio.png)

### Minecraft 3D 着色器与 5-Pass 深度后处理实时编排

顶部一键在 **2D 像素** 与 **3D MC** 模式间切换（打开 `mc3d` 模板自动切入），内置 6 种 MC 3D 网格着色器节点、6 种深度后处理节点（真·宽核泛光、深度地形打光、峰值冲击帧等）及 WebGL1 体素舞台实时渲染，一键导出网易/基岩版完整 RP + BP 资源包：

![VFX Studio 3D MC Preview](docs/assets/studio_mc3d_preview.png)

---

## 特效展示 (Showcase)

### 旗舰像素爆发主体（2D 白模四层引擎 + 同步 DSP 音效）

| 太虚万剑归宗 (Celestial Sword Array) | 九天雷龙降世 (Heavenly Thunder Dragon) | 终焉奇点·天蚀崩界 (Singularity Eclipse) |
| :---: | :---: | :---: |
| ![Celestial Sword Array](docs/assets/celestial_sword_array.gif) | ![Heavenly Thunder Dragon](docs/assets/heavenly_thunder_dragon.gif) | ![Singularity Eclipse](docs/assets/singularity_eclipse.gif) |

### Minecraft 3D 网格与 5-Pass 深度后处理（WebGL1 实时渲染 · by [@Moki-fit](https://github.com/Moki-fit)）

| 3D 炽焰斩击 (MC Molten Slash) | 3D 水墨流金月刃 (MC Ink & Gold Crescent) | 3D 六边形晶盾与光束 (MC Hex Aegis & Beam) |
| :---: | :---: | :---: |
| ![MC 3D Molten Slash](docs/assets/mc3d_molten_slash.gif) | ![MC 3D Ink Gold Crescent](docs/assets/mc3d_ink_gold_crescent.gif) | ![MC 3D Hex Aegis Beam](docs/assets/mc3d_hex_aegis_beam.gif) |

### 经典像素特效样例

| 次元斩击 (Dimensional Slash) | 虚空黑洞 (Black Hole) | 仙侠万剑阵 (Xianxia Sword Array) |
| :---: | :---: | :---: |
| ![Dimensional Slash](docs/assets/dimensional_slash.gif) | ![Black Hole](docs/assets/black_hole.gif) | ![Xianxia Sword Array](docs/assets/xianxia_sword_array.gif) |

---

## 核心特性

1. **正交四层白模与混合像素内核（自由 `32..512` `W×H` 画布）**
   - **形态对象 (Body / Composite / Ribbon / Projectile / Beam / Emitter)**：在可自由调节的 `32..512` 偶数像素 `W×H` 舞台（支持 `128×384` 超长竖幅、`384×128` 超宽横幅、既有 `128×128` 资产自动居中且缩放拖拽绝不裁边）上输出 `0..6` 阶硬像素索引、4×4 Bayer 抖动、暗核覆写与色板驱动半透明柔和烟雾，配合 `pixelfx-kit.js` 高阶几何原语与像素级逆向仿射变换内核。
   - **动态修饰 (Trait)**：拖尾残影、边缘电弧、FBM 侵蚀、星芒闪光等可叠加后处理层。
   - **元素粒子 (Element)**：纯白模无色物理微粒（浮力、抖动、破碎）与声学材质，颜色完全由独立色板连线解耦控制。
   - **7 阶色板 (Palette)**：明度单调递增的 7 阶像素色板，一键换线即可切换全套技能配色。
2. **60 套 `.vfxcard` PixelFX 参考卡生态 & 双轴画廊**
   - 内置 **60 套**覆盖 10 大题材 × 4 大生命周期阶段（起势 12 / 过程 27 / 消散 17 / 完整复合 4）的白模动态参考卡，画廊引入 48 卡 LRU 帧缓存与视口懒渲染；支持选区一键存卡、便携 `.vfxcard.json` 导入导出与 `pixelfx` API-Firewall 外部片段适配。
3. **时空契约复合 AI 锻造 + 「创造性 ↔ 相关性」四维滑动条**
   - 统一支持 **本机 CLI**（自动扫描 `claude` / `codex` / `gemini` 与 `~/.claude/settings.json` 直连）、**OpenAI 兼容 API** 与 **Anthropic 兼容 Messages API**，内置快速/深度思考分流、实时详情抽屉、「立即出代码」接管与「基于已思考继续生成」。
   - **Stage 1 时空契约 → Stage 2 并发锻造**：自动规划共享舞台坐标（原生适配当前 `W×H` 画布）、`zOrder` 遮挡序与活跃帧窗，按生命周期阶段定向绑定 `@参考卡` 源码；底部滑杆一杆联动模型温度、拓扑锁定、源码复刻深度与隐式配卡强度；所有代码经静态安全扫描 + 独立 Node Worker **5 帧像素审美与空间硬校验门禁**验收后热加载即时渲染。
4. **多曲线 & 可旋转椭圆分镜画板**
   - 自由手绘实时防抖与自动平滑拟合、贝塞尔曲线、可旋转圆/椭圆范围工具、单曲线独立备注与错峰时间轴，一键驱动 AI 沿轨迹与区域生成复合主体或保存可复用预设笔触。
5. **专业 PNG 精灵图工坊、透明 MP4 与程序化物理 DSP 音效**
   - 视觉渲染自动输出 `impact / energy / headX / headY` 遥测曲线，结合 `recipe-forge.js`（受 `earshot` 启发的多阶段物理建模合成）与 `sfxCheck` 确定性声学质检实时烘焙 44.1kHz 立体声 WAV；支持专业 PNG 精灵序列图导出工坊、WAV 导出与原比例非正方形高清透明 MP4 封装。
6. **Minecraft（NetEase / 基岩版）2D & 3D 导出桥接 + Electron 桌面端**
   - 支持离线导出 2D 翻转书粒子（`vfx.mjs mc`）与 3D 参数化网格 + ES100/ES300 GLSL + 5-Pass 深度后处理 + Python 2.7 ModSDK 运行时（`vfx.mjs mc3d`）；提供 Web HTTP 与 `electron-vite` 原生桌面端双运行形态，共享同一套运行时无关后端核心 (`vfx-studio/host/`)。

---

## 版本演进摘要 (Release Highlights)

- **V2.9**：自由非正方形画布尺寸（`32..512` 任意 `W×H`、既有资产绝不裁边、AI Stage 1/2 与沙盒全链路原生适配、非正方形 MP4 导出）+ 专业 **PNG 精灵序列图导出工坊**（裁边策略 / 单帧或总图分辨率 / 自定义行列网格 / POT 对齐 / Nearest & Bilinear）。
- **V2.8**：基于 MIT `patch-gg/pixelfx` 全面锻造 **60 套** 10 大题材 × 4 生命周期参考卡、混合像素内核 + `pixelfx-kit.js` 绘元库、底部 **「创造性 ↔ 相关性」** 四维滑动条、元素粒子节点卡片净化，以及彻底修复 AI 生成后后台烘焙竞态导致舞台未即时渲染的问题。
- **V2.7 – V2.6**：`@参考卡` 源码零截断强继承与部件级定向绑定 (`sourceCardId`)、沙箱像素工艺防退化门禁、智能自动连色板、生命周期分类画廊与 4 大基础内置主体高工艺重写，以及 Stage 1 规划提速与断网/鉴权快速失败加固。
- **V2.5 – V2.0**：全面重构为 React 19 + TypeScript + Zustand 哑光毛玻璃工作台与 Electron 桌面端；引入 48px 导航轨、悬停 `+` 无阻力连线、复合主体时空契约 (`vfx-composite-contract/1`)、共享舞台坐标体系、双栏多曲线标注画板、`.vfxcard` 生态、`earshot` 灵感 12 轨物理音效与 `sfxCheck` 声学门禁。
- **社区 PR 合入**：PR #1（[@Moki-fit](https://github.com/Moki-fit)，Minecraft 2D/3D 桥接与 5-Pass 深度后处理）与 PR #2（[@ZYM-GAME](https://github.com/ZYM-GAME)，Codex 自定义 Provider HTTP/SSE 流式兼容）。

完整按时间倒序的版本迭代与 Bug 修复日志请参阅 [CHANGELOG.md](CHANGELOG.md)。

---

## Quick Start

### 环境要求

- **Node.js >= 20**（核心引擎 `vfx-studio/sdk/` 与命令行工具零运行时 npm 依赖）
- **ffmpeg**（可选，仅导出高清透明 MP4 时需要；PNG 精灵序列图与 WAV 音效导出无需 ffmpeg）
- **AI 生成通道**（可选，以下任选其一）：
  - 本机已安装并登录 `claude` / `codex` / `gemini` CLI；或
  - 在工作室左侧「设置」页面中填写任意 OpenAI 兼容或 Anthropic 兼容 API。

### 1. 安装依赖、构建并启动 Web 工作台

```bash
git clone https://github.com/AlanUncommon/anormal-vfx-pix.git
cd anormal-vfx-pix

# 安装前端构建依赖并编译 V2 工作台界面
npm install
npm run build

# 启动本地 VFX Studio 服务（自动兼容端口占用顺延）
npm start
```

启动后在浏览器访问：

```text
http://127.0.0.1:4180/app/
```

### 2. 开发热重载、Electron 桌面端与自动化校验

```bash
# 前端 Vite 开发热重载（配合 npm start 后端 API）
npm run dev

# 启动 Electron 桌面端开发预览 / 构建桌面产物 / 打包目录
npm run electron:dev
npm run electron:build
npm run electron:pack

# TypeScript 类型检查 + 全量自动化单元测试 (38 项)
npm run typecheck
npm test

# 跨平台环境检测与自动修复（Windows / macOS / Linux，可自动安装 ffmpeg）
npm run doctor
npm run setup
```

### 3. 快速上手流程

1. **体验内置模板**：展开左上角悬浮抽屉打开任意内置 `.vfx.json` 模板（如 `烈焰法球`、`黑洞奇点`、`3D 炽焰斩击`），右侧舞台即刻播放像素动画与同步音效。
2. **无阻力四层连线**：悬停任意色板 / 元素 / 笔触 / 特性节点右侧，拖出 `+` 手柄接入目标主体节点；按 `F` 一键自动聚焦，左键拖框选中多主体可右键合并为复合节点。
3. **参考卡联动 AI 锻造**：在左侧「参考库」浏览 60 套动态卡并一键 `@引用到工作台`，或直接在底部毛玻璃输入框键入 `@月牙` / `@剑` / `@雷落` 等触发词，调节 **「创造性 ↔ 相关性」** 滑杆，即可生成带时空契约与同步音效的复合像素特效。
4. **自定义画布范围与多曲线分镜**：点击 2D 舞台右上角 `128×128 ▾` 自由切换 `128×384` 等非正方形尺寸（AI 生成同步适配）；或从节点库打开「多曲线造型画板」绘制轨迹与旋转椭圆驱动生成。
5. **导出成品**：点击顶部绿色 **「导出」** 打开 **PNG 精灵序列图导出工坊**，自定义裁边、单帧/总图分辨率、行列网格、POT 对齐与采样算法；或一键导出 **WAV 音效**、**透明高清 MP4** 与 **MC 3D (RP+BP)**。

> [!TIP]
> **Codex 自定义 Provider 提示**：使用自定义 Codex provider 时，如果「测试连通性」提示响应流断开或重连，可在「设置 → AI 通道 → 本机 CLI → Codex」的 **Codex HTTP/SSE 自定义 provider** 中填写 Codex 配置里当前 `model_provider` 的 ID（例如 `custom`）。测试成功后保存，生成请求将以单次 `-c model_providers.<id>.supports_websockets=false` 通过 HTTP/SSE 连接，不会修改本机 `~/.codex/config.toml`。

### 4. 零依赖 SDK CLI 与 Minecraft（NetEase / 基岩版）导出

核心 SDK CLI 无需 `npm install`，有 Node.js >= 20 即可直接执行校验与离线批渲染：

```bash
# 全量校验内置资产与模板音画一致性
node vfx-studio/sdk/cli/vfx.mjs validate --all

# 1. 导出单个 2D 翻转书粒子 → 暂存目录
node vfx-studio/sdk/cli/vfx.mjs mc vfx-studio/sdk/templates/projectile_fireball.vfx.json out/mc --ns pixvfx --frame 64

# 2. 批量导出模板（附带逐帧单图 --split，供 Mesh / UI 使用）
node vfx-studio/sdk/cli/vfx.mjs mc vfx-studio/sdk/templates out/mc --ns pixvfx --frame 64 --split

# 3. 导出单个 3D 特效包（含 RP + BP + 自动 ES100/材质/Python 静态校验）
node vfx-studio/sdk/cli/vfx.mjs mc3d vfx-studio/sdk/templates/mc3d_molten_slash.vfx.json out/mc3d --ns pixvfx
```

完整参数（`--pack`、`--anchor`、`--size`、`--fps`、`--material`、`--max-frame`）与 3D 着色器/后处理架构详见 [vfx-studio/docs/minecraft-bridge.md](vfx-studio/docs/minecraft-bridge.md)。

---

## 目录结构

```text
.
├── vfx-studio/                     # VFX Studio 工作室与核心零依赖像素引擎
│   ├── server.mjs                  # Web HTTP 宿主入口（零运行时依赖，复用 host/core-handlers.mjs）
│   ├── host/                       # 运行时无关 StudioHostBridge 接口与后端核心句柄
│   ├── electron/                   # Electron Main + Preload IPC 桥与 vfx-asset:// 协议
│   ├── ui/                         # V2 React 19 + TypeScript + Zustand 哑光毛玻璃工作台源码
│   ├── ai/                         # AI 通道、context-engine、part-splitter、card-store、earshot-bridge 与 pixelfx 适配器
│   ├── sdk/                        # 零依赖纯 ESM 四层像素特效、60 卡参考库与物理音效 SDK
│   │   ├── core/                   # IndexSurface、pixelfx-kit、sprite-export、transform 仿射内核、vfx-file 与管线合成器
│   │   ├── cards/                  # 60 套内置 .vfxcard 动态参考卡（4 生命周期 × 10 大题材）
│   │   ├── assets/                 # 内置色板、无色元素粒子、动态修饰、条带笔触与旗舰爆发主体
│   │   ├── audio/                  # recipe-forge 12 轨物理合音引擎、sfx-critic 声学质检与 DSP 内核
│   │   ├── mc3d/                   # Minecraft 3D 参数化网格、ES100/ES300 GLSL、5-Pass 后处理与 WebGL1 舞台
│   │   ├── templates/              # 18 套内置战斗与 3D MC 工程模板
│   │   └── cli/                    # CLI 批量校验、无头渲染、doctor/setup 与 MC 资源包导出工具
│   └── docs/                       # UI 规范 (ui-spec.md)、像素特效设计原则与 Minecraft 桥接文档
├── tests/                          # 自动化单元与全链路回归测试 (node --test)
├── .agents/skills/                 # AI 锻造配套子 Skill（body/texture/trait/element/audio-design）
├── docs/assets/                    # README 展示用动图与 V2.9 高清界面截图
├── NOTICE.md                       # 第三方开源许可声明与设计参考致谢
├── CHANGELOG.md                    # 完整按时间倒序的版本更新与修复日志
└── LICENSE                         # MIT License
```

---

## 开源参考与声明 (Open-Source Credits & Notices)

本项目遵循透明、规范的开源归属原则，完整版权文本、移植边界与依赖许可清单详见 [NOTICE.md](NOTICE.md)：

- **`patch-gg/pixelfx` & Hugo Duprez (Sprite Fusion)（MIT License）**：
  - 上游仓库：<https://github.com/patch-gg/pixelfx> · 算法来源：<https://www.spritefusion.com/pixel-art-vfx>
  - `vfx-studio/sdk/core/pixelfx-kit.js` 与 `vfx-studio/sdk/cards/*` 中标注 `"sourceType": "pixelfx-port"` 的 60 套内置参考卡，在 MIT 许可下移植适配了其程序化像素特效绘元、Bayer 4×4 有序抖动工作流、闭合弹道与确定性粒子/碎片模拟配方。
  - **显式排除声明**：原仓库中非 MIT 许可的 `PatchPixel` 字体文件未包含、未引用亦未分发于本仓库任何位置。
- **架构与设计理念参考（独立纯 JS 从零实现，无上游代码复制）**：
  - **Priompt & DSPy / Ax**：启发了 `vfx-studio/ai/context-engine.mjs` 中的优先级 Token 预算、KV-Cache 静态前缀与 `L2 → L1 → L0` 渐进知识蒸馏设计。
  - **Earshot（程序化物理音效工作流）**：启发了 `vfx-studio/sdk/audio/recipe-forge.js` 的四阶段物理声学合成配方与 `vfx-studio/ai/earshot-bridge.mjs` 的可选本机 CLI 桥接设计。
- **前端与桌面端构建依赖**：核心引擎与服务端保持零运行时 npm 依赖；V2 工作台 UI 与 Electron 桌面端构建基于 **React**、**Zustand**、**Lucide React**、**Vite**、**TypeScript** 与 **Electron**（详见 [NOTICE.md](NOTICE.md)）。

---

## 贡献者 (Contributors)

感谢为 **Anormal VFX Pix** 贡献代码、特效管线与改进建议的开发者：

| 贡献者 | 主要贡献 |
| :--- | :--- |
| **[@AlanUncommon](https://github.com/AlanUncommon)** | 项目发起人与核心作者：四层白模混合像素特效引擎、60 套参考卡生态、程序化物理 DSP 音效引擎、VFX Studio V2 节点工作台与桌面端、多曲线/椭圆画板、时空契约复合 AI 锻造与 5 帧沙箱门禁、自由画布与 PNG 精灵图工坊 |
| **[@Moki-fit](https://github.com/Moki-fit)** | **PR #1**：集成 Minecraft（NetEase / 基岩版）2D 翻转书粒子导出（`vfx.mjs mc`）、3D 参数化网格 / ES100 GLSL / 5-Pass 深度后处理 / Python 2.7 ModSDK 导出管线（`vfx.mjs mc3d`）及 WebGL1 实时 `3D MC` 舞台预览 |
| **[@ZYM-GAME](https://github.com/ZYM-GAME)** | **PR #2**：支持 Codex 自定义 provider 通过单次 `-c model_providers.<id>.supports_websockets=false` 切换 HTTP/SSE 流式连接，补充 provider ID 安全白名单校验、Codex 断流超时诊断提示与连通测试模型回显修正 |

---

## License

本项目采用 [MIT License](LICENSE) 开源；第三方组件与移植算法许可声明见 [NOTICE.md](NOTICE.md)。

---

## 交流群

欢迎加入 **AnormalVFX 微信交流群**，交流像素特效创作、60 套参考卡与多曲线编排玩法、AI 通道配置与功能反馈：

<div align="center">
  <img src="docs/assets/wechat_group_qr.jpg" alt="AnormalVFX 微信交流群二维码" width="260" />
  <p>微信扫码加入「AnormalVFX交流群1」（如二维码过期，可在 Issues 中留言提醒更新）</p>
</div>
