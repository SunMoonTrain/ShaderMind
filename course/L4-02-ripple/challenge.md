做一个冲击波：每 2 秒从画面中心扩出一圈扭曲，扩大的同时变弱。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；`p = uv - 0.5`，`d = length(p)`，往外推的方向 `dir = p / max(d, 0.001)`
- 节奏：每 2 秒一轮，这一轮的进度 `t = fract(iTime / 2.0)`
- 波环：半径 `r = 0.6 * t`
- 推多少：`amount = 0.04 * (1.0 - t) * exp(-abs(d - r) * 30.0)`，只在波环附近推，环越扩越弱
- 取色：`texture(iChannel0, uv + dir * amount).rgb`；iChannel0 是场景图，clamp
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
