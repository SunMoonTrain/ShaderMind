做一个界面背景：横竖各 5 格，每格一个圆角方块，各转各的（有的快、有的慢），颜色在橙和蓝之间各不相同。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；分格 `g = uv * 5.0`，每格的小坐标 `q = fract(g) - 0.5`，格子里一个像素长 `cpx = 5.0 / iResolution.y`
- 每格的随机数：`h = hash12(floor(g))`，用文件开头的 `hash12`
- 转：`turned = rotate(q, iTime * (1.0 + 2.0 * h))`，用文件开头的 `rotate`
- 方块：半宽 0.22、圆角 0.1（整体大小不变），`d = sdBox(turned, vec2(0.22) - 0.1) - 0.1`；形状 `smoothstep(cpx, -cpx, d)`
- 颜色：方块 `mix(vec3(0.95, 0.45, 0.35), vec3(0.35, 0.75, 0.95), h)`，底色 `vec3(0.08, 0.09, 0.12)`，按形状 mix
- 输出：`fragColor = vec4(颜色, 1.0)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
