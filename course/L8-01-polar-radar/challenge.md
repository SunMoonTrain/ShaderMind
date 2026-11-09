做一个完整的雷达屏：深绿圆盘、距离环、带尾巴的扫描线，还有两个目标光点：扫描线扫过时亮一下，再慢慢暗下去。这一节保留透明度，圆盘外面是透明的。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，`float px = 2.0 / min(iResolution.x, iResolution.y);`
- 角度：一个点 q 的方向换成 0 到 1，`fract(atan(q.y, q.x) / 6.28318)`，正右是 0、逆时针增加
- 圆盘：半径 0.9，`disc = smoothstep(px, -px, length(p) - 0.9)`，当作透明度
- 扫描线：每 2 秒逆时针转一圈，`beam = fract(iTime / 2.0)`；尾巴 `trail = exp(-6.0 * fract(beam - 这一点的角度))`
- 距离环：每隔 0.3 一圈，`rings = smoothstep(3.0 * px, 0.0, abs(fract(r / 0.3 + 0.5) - 0.5) * 0.3)`（挑战里的环粗一点，3 个像素），r 是 `length(p)`
- 两个目标在 (−0.15, 0.48) 和 (0, −0.65)：每个的形状是 `smoothstep(0.05, 0.03, length(p - 目标))`，亮度是 `exp(-3.0 * fract(beam - 目标的角度))`，两个的「形状 × 亮度」加起来记作 blips
- 颜色：`vec3(0.02, 0.12, 0.05) + vec3(0.1, 0.8, 0.3) * (0.7 * trail + 0.3 * rings) + vec3(0.6, 1.0, 0.6) * blips`
- 输出：`fragColor = vec4(颜色, disc)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
