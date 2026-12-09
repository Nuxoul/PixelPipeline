# 等离子电弧能量爆 (Plasma Explosion)
- 核心工艺：复刻 `patch-gg/pixelfx/explosions/plasma-explosion`。零烟尘纯能量美学：瞬白爆发 -> 等离子球由实心急剧膨胀为边缘锋利、中心挖空减薄的空壳（`carveDisc` + Bayer 边界）-> 两条不同倾角透视环错向扩张 -> 球壳表面高频刷出短促分叉电弧（`generateBolt`）。
