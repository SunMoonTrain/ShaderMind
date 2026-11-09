做冲刺效果：四周拉成指向中心的模糊，红、绿、蓝拉得不一样长，边上出彩边；强度随时间一下一下地变。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；离开中心的方向 `dir = uv - 0.5`
- 冲刺的强弱：`k = 0.5 + 0.5 * sin(iTime * 2.0)`
- 往中心取 8 个点（i 是 0 到 7），`t = float(i) / 8.0`；红、绿、蓝各读各的：
  - 红：`uv - dir * t * 0.16 * k` 处的 `.r`
  - 绿：`uv - dir * t * 0.12 * k` 处的 `.g`
  - 蓝：`uv - dir * t * 0.08 * k` 处的 `.b`
- 三个分量各自加起来，最后除以 8；iChannel0 代替屏幕，clamp
- 输出：`fragColor = vec4(颜色, 1.0)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
