给一枚金币加上流光：每 1.8 秒，一道斜着的亮光扫过金币。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 抗锯齿：`float px = 2.0 / min(iResolution.x, iResolution.y);`，金币的形状 = `smoothstep(px, -px, d)`
- 金币：圆心 (0, 0)、半径 0.5 的圆，距离记作 d，用文件开头的 `sdCircle` 算；颜色 `vec3(0.95, 0.70, 0.20)`，背景 `vec3(0.10, 0.10, 0.14)`，`col = mix(背景, 金色, 金币的形状)`
- 亮带的位置：亮带沿着 x − y = pos 这条斜线（像「/」）。pos 每 1.8 秒一轮：t = 0 时是 −1.5，匀速走到 1.5，然后从头再来
- 亮带的样子：`band = smoothstep(0.12, 0.0, abs(p.x - p.y - pos))`
- 只亮在金币上，而且是加上去的：`col += vec3(0.8, 0.75, 0.6) * band * 金币的形状`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
