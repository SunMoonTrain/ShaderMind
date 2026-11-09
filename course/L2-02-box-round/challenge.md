画一个圆角按钮，左边有一个圆形的图标。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 按钮：中心在 (0.0, 0.0)，半宽 0.7、半高 0.28，圆角半径 0.1（整体大小不变），颜色 `vec3(0.25, 0.55, 0.95)`
- 图标：圆心 (-0.42, 0.0)、半径 0.14 的白色圆 `vec3(1.0)`，叠在按钮上面
- 背景：`vec3(0.93, 0.94, 0.96)`
- 距离用文件开头的 `sdBox`、`sdCircle` 算
- 抗锯齿：`float px = 2.0 / min(iResolution.x, iResolution.y);`，每个形状 = `smoothstep(px, -px, 它的距离)`
- 叠的顺序：先 `mix(背景, 按钮色, 按钮形状)`，再在结果上 `mix(col, 白色, 图标形状)`
- 可用的输入：`fragCoord`、`iResolution`
