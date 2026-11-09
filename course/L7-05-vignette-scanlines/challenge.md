做一台老电视：画面在往外鼓的显像管里，管外是黑的，四角暗下去，一条亮带从上往下慢慢滚。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`，再算 `c = uv - 0.5`（离画面中心的偏移）
- 管子往外鼓：取色坐标 `st = 0.5 + c * (1.0 + 0.3 * dot(c, c))`，离中心越远往外取得越多
- 管外：st 的 x 或 y 跑出 0 到 1 的地方是黑的。`inside = step(0.0, st.x) * step(st.x, 1.0) * step(0.0, st.y) * step(st.y, 1.0)`，颜色乘上它
- 画面：`texture(iChannel0, st).rgb`；iChannel0 代替屏幕，clamp
- 暗角：`v = smoothstep(0.35, 0.75, length(c))`，颜色乘 `1.0 - 0.7 * v`
- 亮带：每 2 秒从上滚到下，`y = 1.0 - fract(iTime / 2.0)`；`band = smoothstep(0.08, 0.0, abs(st.y - y))`；颜色加上 `0.15 * band * inside`
- 顺序：先读画面乘 inside，再乘暗角，最后加亮带；输出 `fragColor = vec4(颜色, 1.0)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
