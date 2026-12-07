# Minecraft / NetEase 桥接（`vfx.mjs mc`）

把任意 `.vfx.json`（或整套模板目录）离线渲染成**网易我的世界 / 基岩版资源包可直接加载的翻转书粒子（flipbook particle）**：垂直条带图集 PNG + `particles/*.particle.json` + 程序化 WAV 音效 + `sound_definitions.json` 合并。

像素特效天生适合 billboard 粒子——四层白模管线的输出（128×128 舞台、逐帧前后双层）正好等价于一张逐帧动画贴图，所以桥接不需要改内核，只做「合成 → 对齐 → 降采样 → 拼条带 → 写定义」。

---

## 一、格式依据

桥接输出的字段约定，均按网易我的世界 / 基岩版（Bedrock）实机资源包规范校准：

| 事实 | 规范说明 |
| :--- | :--- |
| 粒子定义放 `RP/particles/*.particle.json`，`format_version` 为 `1.10.0` | `<your-mc-project>/RP/particles/`（基岩版标准粒子目录） |
| 序列帧贴图是**垂直条带**：宽=单帧边长，高=边长×帧数 | 例如单帧 `8×8` 共 23 帧 → `8×184` 垂直条带图集 |
| `texture_width` / `texture_height` 填贴图**像素**尺寸，`size_UV`=单帧尺寸，`step_UV`=[0, 帧高] | 标准 flipbook UV 步进配置 |
| `max_frame` 取**帧总数**（不是末帧索引） | 例如 23 帧写 `"max_frame": 23` |
| `stretch_to_lifetime: true` + `loop: false` 才是「一生播一遍」 | 单次播放粒子生命周期约定 |
| 材质用 `particles_alpha` | 标准透明混合材质 |

> 本桥接沿用 `max_frame = 帧总数` 这一约定。若某个目标工程/版本按「末帧索引」解释，末尾 1 帧会采样越界（透明），不影响主体观感；需要时可用 `--max-frame index` 切换。

---

## 二、命令

```bash
# 单个特效 → 暂存目录（产出 RP 相对结构，可整体拷进资源包）
node vfx-studio/sdk/cli/vfx.mjs mc <file.vfx.json> <outDir> --ns pixvfx --frame 64

# 整套模板批量导出
node vfx-studio/sdk/cli/vfx.mjs mc vfx-studio/sdk/templates <outDir> --ns pixvfx --frame 64 --split

# 直接写进一个已存在的资源包根目录（增量，不覆盖其它条目）
node vfx-studio/sdk/cli/vfx.mjs mc <file.vfx.json> <忽略> --pack "<path/to/your/RP>" --ns pixvfx
```

### 参数

| 参数 | 默认 | 说明 |
| :--- | :--- | :--- |
| `--pack <RP 目录>` | — | 直接部署到资源包根（`textures/` `particles/` `sounds/` 都会就地写入）。与 `outDir` 互斥，优先 `--pack` |
| `--ns <命名空间>` | `pixel` | 粒子 identifier 前缀与贴图/音效子目录名，`^[A-Za-z0-9_]$` 之外的字符会被替换 |
| `--name <名字>` | 源文件名 | 输出文件名与粒子短名 |
| `--frame <边长>` | `64` | 单帧像素边长（8–128）。128 = 不降采样，保留原分辨率 |
| `--size <格>` | `1.0` | 粒子 billboard 边长（游戏内方块单位） |
| `--fps <帧率>` | 工程 fps | 翻转书播放帧率；同时决定粒子存活时长（帧数/fps） |
| `--material <材质>` | `particles_alpha` | 需要叠加发光可试 `particles_blend`（目标工程须存在该材质） |
| `--anchor <模式>` | `auto` | 见下节 |
| `--split` | 关 | 额外导出逐帧单图到 `textures/particle/<ns>/<name>_frames/`，供 Mesh / 旧版 effect / UI 使用 |
| `--max-frame <模式>` | `count` | `count`（帧总数，基岩版常见约定）/ `index`（末帧索引） |

### 锚点（`--anchor`）

`.vfx.json` 的舞台是 128×128，弹道类模板会让特效**横穿舞台**；直接做成 billboard 会飞出画面。

| 模式 | 行为 |
| :--- | :--- |
| `auto`（默认） | 只有工程里存在 `projectile` / `beam` 层时才用遥测弹头对齐，其余保持原构图 |
| `head` | 用 `pipeline` 输出的逐帧遥测 `headX/headY` 把弹头拉到画布中心；无遥测帧按前后填充延续，末期不会弹回 |
| `centroid` | 每帧按 alpha 质心居中（适合对称爆发，不适合挥砍弧线） |
| `none` | 完全保留舞台构图 |

`ribbon` / `body` / `emitter` 层的遥测**刻意不参与** `auto` 对齐——否则斩击弧线会被裁掉半截（踩过的坑）。

---

## 三、产物结构

```text
<packRoot>/
├── textures/particle/<ns>/<name>.png              # 垂直条带，<frame> × <frame*N>
├── textures/particle/<ns>/<name>_frames/          # 仅 --split
│   └── frame_00.png …
├── particles/<ns>_<name>.particle.json            # identifier: <ns>:<name>
├── sounds/<ns>/<name>.wav                          # 44.1kHz / 16-bit 立体声
├── sounds/sound_definitions.json                   # 增量合并，键为 <ns>.<name>
└── mc-manifest.json                                # 本次转换清单 + 失败列表
```

生成的粒子是「一次性单粒子翻转书」：`emitter_rate_instant.num_particles = 1`，`emitter_lifetime_once.active_time = N/fps`，粒子存活期与帧序列等长，播完即灭。

---

## 四、游戏内验证

```mcfunction
# 直接在某点播一次
/particle pixvfx:projectile_fireball ~ ~1 ~

# 配合音效
/playsound pixvfx.projectile_fireball @a ~ ~ ~
```

观察点：

1. 贴图方向是否正（`rotate_xyz` 会跟随相机；若发现上下颠倒，检查 `texture_height` 与 `size_UV` 是否一致）。
2. 播放速度是否与设计帧率一致（`--fps` 与工程 fps 不同会变速）。
3. 尺寸是否合适（`--size` 太小则看不清像素，太大则糊）。
4. 若完全不显示：先确认 `particles/*.particle.json` 已被资源包加载（`/particle` 补全列表里能否搜到 identifier），再确认材质名在目标工程 `materials/` 里存在。

---

## 五、边界与已知限制

1. **旧版 `effects/*.json`（`particleeffect`）不支持翻转书。** 那种格式只有单一 `texture` 字段，没有 uv/flipbook。如果目标工程只有 `RP/effects/`，有两条路：
   - 迁移到 `RP/particles/`（基岩粒子在新版网易/基岩工程里可用）；
   - 或 `--split` 导出逐帧图，交给 Mesh 面片 / GLSL / UI 自己按时间换图。
2. **主体特效不该只靠粒子。** 按高阶特效规范，`effect` 适合灰烬、碎屑、烟雾等辅助层，主体（大范围 AOE、光刃、法阵）建议 Mesh + GLSL + Python 驱动。本桥接的定位是「像素风格特效的快速实机化通道」，不是替代 Mesh 管线。
3. **不加后处理。** 像素特效自带的辉光/闪白已经在帧里烘焙完了，进游戏后不要再叠 BLOOM，否则会过曝成白块。
4. **条带高度有上限。** 帧数越多贴图越高（64 边长 × 25 帧 = 64×1600）。超过约 100 帧建议降到 `--frame 32`，或拆成多套粒子。

---

## 六、工作流集成

`mc` 只做**资产生成**，不接触游戏进程。产出目录是标准 RP 相对结构，因此：

- 想要实机预览：将导出的资源包目录拷入目标 MC 工程（或通过 `--pack` 直接写入）后在游戏内执行 `/particle`；
- 想要自动化管线接入：可解析根目录 `mc-manifest.json` 中的 `texture`、`particleFile` 与 `soundKey` 字段；
- 想要批量产出：`mc vfx-studio/sdk/templates <out> --split` 可一键导出全套内置模板，`spawnHint` 会打印全部 `/particle` 命令。
