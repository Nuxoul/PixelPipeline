# 弯月疾斩 (Sword Slash · PixelFX Craft)
- 核心工艺：复刻 `patch-gg/pixelfx/melee/sword-slash`。采用倾斜椭圆锥形刀光 `drawCrescentSmear`（外缘白热 `lv=6`，内侧随年龄与尾部逐阶冷却 `5->4->3->2`，尾端通过 4×4 Bayer 抖动自然溶解），叠合慢半拍的细内回声弧与残留点迹，斩末爆出锐利星芒与沿切线飞溅并弹地的物理火星。
- 关键函数：`drawCrescentSmear`、`SimParticles(P.SPARK/P.MOTE)`、`drawSparkle`。
