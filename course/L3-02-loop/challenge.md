做一个「加载中」的三个点：三个点轮流亮一下，再慢慢暗回去。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 抗锯齿：`float px = 2.0 / min(iResolution.x, iResolution.y);`，每个点的形状 = `smoothstep(px, -px, 它的距离)`
- 三个点：圆心 (−0.4, 0)、(0, 0)、(0.4, 0)，半径都是 0.1，距离用文件开头的 `sdCircle` 算
- 节奏：每 1.2 秒一轮。左边第 1 个点的进度是 `fract(iTime / 1.2)`；第 2 个点比第 1 个晚三分之一轮，第 3 个点再晚三分之一轮
- 每个点的颜色 = `mix(vec3(0.25, 0.27, 0.32), vec3(0.40, 0.80, 1.00), 1.0 - 它的进度)`：一轮刚开始时最亮，慢慢暗回灰色
- 背景是 `vec3(0.08, 0.09, 0.12)`；从左到右一个一个叠上去：`col = mix(col, 这个点的颜色, 这个点的形状)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
