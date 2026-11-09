做一团篝火：火苗只在画面中间，越往上越窄、越弱，最后收成尖。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`
- 噪声：`n = fbm(vec2(uv.x * 4.0, uv.y * 3.0 - iTime * 1.5))`，往上卷；用文件开头的 `fbm`
- 火苗的半宽随高度变窄：`width = 0.02 + 0.25 * (1.0 - uv.y)`；横向的形状 `shape = 1.0 - smoothstep(0.0, width, abs(uv.x - 0.5))`
- 火的强度：`flame = n * shape * (1.0 - uv.y) * 2.5`
- 上色：和讲解里的色带一样，从黑 `vec3(0.0)` 开始，flame 在 0.1 到 0.4 之间变成暗红 `vec3(0.6, 0.05, 0.0)`，0.4 到 0.7 之间变成橙 `vec3(1.0, 0.45, 0.0)`，0.7 到 1.0 之间变成亮黄 `vec3(1.0, 0.9, 0.4)`；每段都是 `col = mix(col, 这段的颜色, smoothstep(段的起点, 段的终点, flame))`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
