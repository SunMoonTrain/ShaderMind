做一个低血量警告：画面四周压暗，四周再一下下泛起红光。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；底层 `base = texture(iChannel0, uv).rgb`（场景）
- 暗角：离画面中心越远越强，`v = smoothstep(0.25, 0.75, length(uv - 0.5))`
- 压暗（乘）：`col = base * (1.0 - 0.7 * v)`
- 泛红（滤色）：`pulse = 0.5 + 0.5 * sin(iTime * 6.0)`，红色那层 `red = vec3(0.9, 0.1, 0.1) * v * pulse`，按滤色叠到 col 上
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
