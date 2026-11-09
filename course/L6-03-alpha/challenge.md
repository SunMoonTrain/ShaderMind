做一个能叠在任何背景上的光圈：圆环本身亮黄，外面一圈橙色的光晕，整体一闪一闪。这一节保留透明度，背景要留成透明的。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)；`float px = 2.0 / min(iResolution.x, iResolution.y);`
- 圆环：半径 0.5 的圆的边上，半宽 0.04，距离 `ring = abs(sdCircle(p, 0.5)) - 0.04`（用文件开头的 `sdCircle`）；环的形状 `shape = smoothstep(px, -px, ring)`
- 光晕：`glow = exp(-10.0 * max(ring, 0.0))`
- 颜色：`mix(vec3(1.0, 0.5, 0.1), vec3(1.0, 0.95, 0.7), shape)`，环上亮黄、外面橙
- alpha：`max(shape, glow * 0.8)`，再乘 `0.75 + 0.25 * sin(iTime * 4.0)` 一闪一闪
- 输出：`fragColor = vec4(颜色, alpha)`，颜色不用先乘 alpha
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
