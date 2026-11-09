做一个八瓣、会转的万花筒：场景折成八份、每份里对折，整个慢慢转，画面稍微放大一点，越往外越暗。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`
- 极坐标：`r = length(p)`，`a = atan(p.y, p.x) + iTime * 0.4`（加上的是转动）
- 折：一份是 `seg = 6.28318 / 8.0`；先 `a = mod(a, seg)`，再 `a = abs(a - seg / 2.0)`
- 换回 x、y 并放大：`q = r * vec2(cos(a), sin(a)) * 0.8`
- 颜色：`texture(iChannel0, q * 0.5 + 0.5).rgb`，再乘 `1.0 - 0.3 * r`；iChannel0 代替屏幕，clamp
- 输出：`fragColor = vec4(颜色, 1.0)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
