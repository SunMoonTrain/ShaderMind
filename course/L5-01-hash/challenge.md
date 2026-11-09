做一片闪烁的星空：画面分成 12 × 12 格，每格一颗星，位置和闪的节奏都随机。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；格子编号 `cell = floor(uv * 12.0)`，格子里的坐标 `local = fract(uv * 12.0)`（0 到 1）
- 星星的位置（格子里的坐标）：`hash22(cell) * 0.6 + 0.2`，在 0.2 到 0.8 之间，不会挨着格子边
- 星星的样子：这个像素离星星的距离记作 d（按格子里的坐标量），形状 `shape = smoothstep(0.15, 0.0, d)`
- 闪烁：`twinkle = 0.5 + 0.5 * sin(iTime * 3.0 + hash12(cell) * 6.2832)`，每颗星从不同的地方开始闪
- 颜色：底色 `vec3(0.02, 0.03, 0.08)`，加上 `vec3(1.0, 0.95, 0.8) * shape * twinkle`
- 哈希用文件开头的 `hash12`、`hash22`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
