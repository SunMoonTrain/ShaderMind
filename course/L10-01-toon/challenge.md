做一个完整的卡通球：暗面、中间、亮面三块颜色，一个硬边的高光，轮廓上勾一道深色的线。

- 点积：`d = dot(normal, iLightDir)`
- 三块颜色：暗面 `vec3(0.25, 0.18, 0.42)`；用 `smoothstep(-0.1, -0.08, d)` 混上中间色 `vec3(0.75, 0.35, 0.45)`；再用 `smoothstep(0.45, 0.47, d)` 混上亮面 `vec3(1.0, 0.75, 0.5)`
- 高光：半程向量，80 次方，再用 `smoothstep(0.5, 0.55, 高光)` 混上白色
- 勾边：`facing = max(dot(normal, view), 0.0)`，用 `smoothstep(0.32, 0.28, facing)` 混上 `vec3(0.1, 0.06, 0.15)`，放在最后
- 可用的输入：`pos`、`normal`、`iCameraPos`、`iLightDir`
