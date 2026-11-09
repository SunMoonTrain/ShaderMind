做一个「烧掉」的转场：场景按噪声的高低一块块烧成砖墙，正在烧的边上有一圈火光。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`
- 两层：底层 `a = texture(iChannel0, uv).rgb`（场景），上层 `b = texture(iChannel1, uv * 2.0).rgb`（砖墙，铺成 2×2）
- 进度：每 2 秒一轮，`progress = fract(iTime / 2.0)`
- 噪声：`n = fbm(uv * 5.0)`，用文件开头的 `fbm`
- 遮罩：`mask = smoothstep(-0.02, 0.02, progress - n)`，颜色 `col = mix(a, b, mask)`
- 火光：离正在烧的边越近越亮，`edge = smoothstep(0.06, 0.0, abs(progress - n))`；加到颜色上：`col += vec3(1.0, 0.45, 0.1) * edge`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
