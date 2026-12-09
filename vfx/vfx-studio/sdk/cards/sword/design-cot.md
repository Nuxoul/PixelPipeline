# 太虚飞剑贯落 (Celestial Flying Sword)
- 核心工艺：复用共享雕塑级宝剑原语 `drawPixelSword(surf, cx, cy, len, width, ang, vx, vy, fadeU)`（严格保持双面明暗剑脊、展翼护手、剑柄尾珠与 `ang = Math.PI * 0.5` 剑尖垂直向下），叠合 `pixelfx-kit` 的 Bayer 轨迹环、透视震地波纹、星芒顿帧与地面弹跳物理火星。
