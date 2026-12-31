做一个完整的全息方块：扫描线、棱边、扫过去的亮带叠在一起，整体微微闪烁。

- 扫描线：`line = 0.5 + 0.5 * sin(pos.y * 60.0 - iTime * 5.0)`
- 棱边：`toEdge = min(uv, 1.0 - uv)`，`edge = smoothstep(0.04, 0.0, 两个分量里小的那个)`
- 亮带：`bandY = fract(iTime * 0.4) * 1.4 - 0.7`，`band = exp(-25.0 * abs(pos.y - bandY))`
- 闪烁：`flicker = 0.85 + 0.15 * sin(iTime * 23.0)`
- 颜色：`mix(vec3(0.25, 0.75, 1.0), vec3(0.9, 1.0, 1.0), max(edge, band))`
- 不透明度：`(0.05 + 0.2 * line + 0.7 * edge + 0.5 * band) * flicker`；背面再乘 0.35
- 可用的输入：`pos`、`uv`、`gl_FrontFacing`、`iTime`
