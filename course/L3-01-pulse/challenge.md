做一盏呼吸灯：圆形的灯，光晕一会儿收窄一会儿散开。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 灯：圆心 (0, 0)、半径 0.2 的圆，距离记作 d，用文件开头的 `sdCircle` 算
- 光晕：`glow = exp(-k * max(d, 0.0))`（第 2 级外发光的写法），k 越大光晕越窄
- k 的节奏：在 4 和 12 之间来回，周期 2 秒；t = 0 时 k 是 8，接着先变大
- 颜色：`vec3(1.0, 0.6, 0.2) * glow` 加到底色 `vec3(0.05, 0.04, 0.08)` 上
- 灯和光晕之间没有硬边（glow 在灯的边上正好是 1），这道题不用抗锯齿
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
