做一个从头往尾烧过去的溶解：鱼头（右边）先烧、鱼尾最后烧，烧着的地方一圈火边，离线越近越亮。这一节保留透明度，烧掉的地方要变透明。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；精灵 `s = texture(iChannel0, uv)`，iChannel0 代替精灵，clamp
- 什么时候烧到：`n = fbm(uv * 6.0) * 0.4 + (1.0 - uv.x) * 0.6`，用文件开头的 `fbm`
- 进度：每 2 秒一轮，`progress = fract(iTime / 2.0) * 1.2 - 0.1`
- 还在不在：`keep = smoothstep(-0.02, 0.02, n - progress)`
- 火边：`edge = smoothstep(0.1, 0.0, abs(n - progress))`
- 火光色：从橙 `vec3(1.0, 0.35, 0.05)` 到亮黄 `vec3(1.0, 0.9, 0.4)`，按 `smoothstep(0.05, 0.0, abs(n - progress))` 混，离线越近越黄
- 颜色：`mix(s.rgb, 火光色, edge)`；透明度：`s.a * max(keep, edge)`
- 输出：`fragColor = vec4(颜色, 透明度)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
