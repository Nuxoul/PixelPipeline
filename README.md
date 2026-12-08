# PixelPipeline

像素素材管线 + 2D 技能特效管线，在自己电脑上跑的网页工具。只需要 Node.js 20 以上。

| 目录 | 是什么 | 状态 |
|---|---|---|
| `vfx/` | 技能特效工作台，基于 [anormal-vfx-pix](https://github.com/AlanUncommon/anormal-vfx-pix)（MIT），加了「导出到引擎」 | 能用 |
| `pixel/` | 像素工作台：AI 出图 → 整理成真像素 → 手改 → 素材库 → 导出；人物动画 | 能用（地图还没做） |
| `docs/` | 立项调研、方案、对上游的改动清单 | |

## 启动

- Windows：双击 `像素工作台.exe`（没有黑窗口，独立窗口，右下角有图标；第一次先双击 `tools\app\build.cmd` 编出来），或者双击 `start.cmd`
- macOS / Linux：`sh start.sh`

会同时启动两个工作台并打开浏览器：像素工作台 `http://127.0.0.1:4280/`，技能特效工作台 `http://127.0.0.1:4180/app/`（端口被占用时会换，以窗口里打印的地址为准）。关掉窗口两个都停。

## 像素工作台

1. **设置** → 添加 AI 服务：名称、接口地址（如 `https://api.example.com/v1`）、API 密钥、接口格式（OpenAI Images 或 Chat Completions）→「获取列表」勾模型 → 保存。密钥只存在自己电脑的 `pixel/data/services.json`，不进 git。
2. **出图**：选类型（道具、图标、人物定稿、地块……）、写描述、定尺寸和颜色数 → 生成。
3. 点一张出的图 → **整理成像素**：自动找像素格子、缩回原尺寸、合并颜色、去背景、清杂点，可加描边、放到固定画布；不满意就「手改像素」。
4. 存进**素材库**，在素材库里导出到 通用 / Roblox / Unity / Godot（和特效同一套格式规矩）。
5. **人物动画**：拿人物定稿生成各方向和动作（默认 移动、攻击、死亡、待机）。
6. **风格模板**（设置 → 风格模板）：一段加在每次出图提示词最前面的话，可带固定色板和最多 4 张风格参考图。出图和人物动画选同一个风格，同一批素材画风就统一。团队风格存在 `pixel/presets/styles.json`（参考图在 `pixel/presets/style-refs/`），提交 git 大家都有；我的风格只在自己电脑。
7. **合批**：素材库点「多选」，勾几个素材 →「合批」：拼成尽量少、尽量小的大图（动画素材按帧放），同时出通用 JSON、Unity 切好的 Sprite、Godot 的 AtlasTexture / SpriteFrames、Roblox 的切图数据和显示 / 播放模块。

团队共用的预设在 `pixel/presets/presets.json`，改了提交 git 大家都有。自己的数据（原图、素材库、导出）都在 `pixel/data/`，不进 git。

没有 AI 服务也能试：`node pixel/test/mock-ai.mjs`，在设置里填 `http://127.0.0.1:14299`、密钥 `sk-test`（假服务，出的是假图）。

## 导出到游戏引擎

打开一个特效 → 右侧「导出到引擎」→ 选目标 → 导出。文件在 `vfx/vfx-studio/projects/exports/<导出名>/`，每个目标的文件夹里有 `README.txt`。

| 目标 | 出什么 |
|---|---|
| 通用 | 图集 PNG + 单帧 PNG + JSON（Aseprite 数组格式，Phaser 等能直接读）+ WAV |
| Roblox | 粒子格子图（2×2 / 4×4 / 8×8，最大 1024）+ `.rbxmx`（Attachment + ParticleEmitter）+ `PixelVfxPlayer.lua` 播放模块 |
| Unity | 图集 + `.meta`（自动切成 Sprite、Point 过滤、不压缩）+ `.anim` 逐帧动画 |
| Godot 4 | 图集 + `SpriteFrames`（.tres）+ `AnimatedSprite2D` 场景（.tscn） |

批量导出（命令行）：

```
cd vfx
node vfx-studio/sdk/cli/engine-export.mjs <特效.vfx.json 或文件夹> <输出文件夹> --target all
```

参数见 `vfx/vfx-studio/sdk/cli/engine-export.mjs` 开头的说明。

## 合并原作者的更新

`vfx/` 是用 git subtree 引进来的：

```
git subtree pull --prefix=vfx https://github.com/AlanUncommon/anormal-vfx-pix.git main --squash
```

我们改过的地方见 `docs/vfx-改动清单.md`，合并有冲突时照着它对。
