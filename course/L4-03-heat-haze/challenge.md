做火堆上方的一柱热浪：火堆在右边那栋深色高楼前面，只有那一竖条在晃，越靠近地面、越靠近中线晃得越厉害。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`，画面左下角是 (0, 0)、右上角是 (1, 1)
- 柱子：以 x = 0.83 为中线，`column = 1.0 - smoothstep(0.0, 0.15, abs(uv.x - 0.83))`
- 高度：`height = 1.0 - smoothstep(0.0, 0.8, uv.y)`
- 晃动：两层 sin 叠起来，`wobble = sin(uv.y * 50.0 - iTime * 7.0) + 0.5 * sin(uv.y * 19.0 - iTime * 4.0)`
- 偏移：只挪 x，`offset = 0.015 * column * height * wobble`
- 取色：`texture(iChannel0, uv + vec2(offset, 0.0)).rgb`；iChannel0 是场景图，clamp
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
