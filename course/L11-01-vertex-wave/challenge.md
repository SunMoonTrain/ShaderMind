做一个又呼吸又起波的圆环：整体一胖一瘦，表面还有波沿着大圈转。

- 胖瘦：`breathe = 0.03 * sin(iTime * 2.0)`
- 波：`wave = 0.03 * sin(uv.x * 6.28318 * 8.0 - iTime * 5.0)`，uv.x 沿大圈走一圈是 0 到 1，所以一圈正好 8 个波，首尾接得上
- 顶点沿法线走 `breathe + wave`
- 颜色：`vec3(1.0, 0.55, 0.4) * (0.25 + 0.75 * diff)`，diff 是漫反射
- `mainVertex` 和 `mainSurface` 都要写
- 可用的输入：`pos`、`normal`、`uv`、`iLightDir`、`iTime`
