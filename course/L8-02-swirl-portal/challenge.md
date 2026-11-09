做传送门打开：门从中间一点张开到半径 0.7，再停一会儿，每 2 秒一轮；门里是转着的漩涡，越往中心越暗，门边一圈紫光。这一节保留透明度，门外是透明的。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，`float px = 2.0 / min(iResolution.x, iResolution.y);`，`r = length(p)`
- 门的半径：`radius = 0.7 * smoothstep(0.0, 0.5, fract(iTime / 2.0))`
- 漩涡：`q = rotate(p, 4.0 * (radius - r) + iTime * 1.5)`，用文件开头的 `rotate`
- 颜色：`texture(iChannel0, q * 0.5 + 0.5).rgb`，再乘 `smoothstep(0.0, 0.7, r)`（越往中心越暗）；iChannel0 是场景图，clamp
- 门里：`inside = smoothstep(px, -px, r - radius)`
- 门边：`glow = exp(-20.0 * abs(r - radius))`；颜色往 `vec3(0.7, 0.3, 1.0)` 按 glow 混
- 输出：`fragColor = vec4(颜色, max(inside, glow))`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
