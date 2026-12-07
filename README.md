# PixelPipeline

像素素材管线 + 2D 技能特效管线，在自己电脑上跑的网页工具。只需要 Node.js 20 以上。

| 目录 | 是什么 | 状态 |
|---|---|---|
| `vfx/` | 技能特效工作台，基于 [anormal-vfx-pix](https://github.com/AlanUncommon/anormal-vfx-pix)（MIT），加了「导出到引擎」 | 能用 |
| `pixel/` | 像素素材（人物 / 道具 / 地图） | 还没开始 |
| `docs/` | 立项调研、方案、对上游的改动清单 | |

## 启动技能特效工作台

- Windows：双击 `start.cmd`
- macOS / Linux：`sh start.sh`

浏览器打开 `http://127.0.0.1:4180/app/`（端口被占用时会换，以窗口里打印的地址为准）。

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
