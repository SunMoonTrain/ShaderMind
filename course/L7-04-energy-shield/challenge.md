做护盾挨打：完整的护盾（边亮、外圈光、流动的纹路），每 2 秒在右上方挨一下，从打中的地方荡开一圈波纹，越荡越大、越来越淡。这一节保留透明度。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，`float px = 2.0 / min(iResolution.x, iResolution.y);`
- 护盾：半径 0.8 的圆，`d = sdCircle(p, 0.8)`（用文件开头的 `sdCircle`）；形状 `inside = smoothstep(px, -px, d)`
- 边亮：`rim = pow(clamp(length(p) / 0.8, 0.0, 1.0), 4.0)`
- 外圈光：`glow = exp(-12.0 * max(d, 0.0))`
- 纹路：`flow = smoothstep(0.5, 0.75, fbm(p * 3.0 + vec2(0.0, iTime * 0.5)))`
- 挨打之后过了多久：`since = fract(iTime / 2.0) * 2.0`；打中的地方是 (0.45, 0.35)
- 波纹：到打中点的距离减去 `since * 1.2` 取绝对值，`smoothstep(0.06, 0.0, 这个绝对值)`，再乘 `exp(-1.5 * since)` 和 inside，记作 ring
- 颜色：`mix(vec3(0.2, 0.6, 1.0), vec3(0.85, 0.95, 1.0), max(rim, ring))`
- 透明度：`inside * (0.08 + 0.7 * rim + 0.3 * flow + ring) + (1.0 - inside) * glow * 0.6`
- 输出：`fragColor = vec4(颜色, 透明度)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
