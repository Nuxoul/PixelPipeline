# 引力透镜黑洞漩涡 (Gravitational Black Hole · PixelFX Craft)
- 核心工艺：复刻 `patch-gg/pixelfx/shadow/black-hole`。在像素着色循环中实施真实引力弯曲（`k = 1 - E*E/(r*r)`）让远端吸积盘拱起在事件视界上下方，结合多普勒亮暗偏移（靠近侧更亮）、4×4 Bayer 色阶过渡、黑曜视界中心（`putOverwrite(..., 1)`）、光子环与螺旋吸入被潮汐拉丝的碎岩流。
