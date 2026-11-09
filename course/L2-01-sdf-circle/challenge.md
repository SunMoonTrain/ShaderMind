用两个圆拼一个雪人的剪影，再上色。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 下面的圆：圆心 (0.0, -0.3)，半径 0.45；上面的圆：圆心 (0.0, 0.4)，半径 0.3；两个用 `min` 合起来
- 距离用文件开头的 `sdCircle` 算，先把坐标挪到圆心：`sdCircle(p - 圆心, 半径)`
- 抗锯齿：`float px = 2.0 / min(iResolution.x, iResolution.y);`，形状 = `smoothstep(px, -px, d)`
- 形状的颜色是 `vec3(0.95, 0.95, 1.00)`，背景是 `vec3(0.10, 0.15, 0.30)`，最后的颜色 = `mix(背景, 形状色, 形状)`
- 可用的输入：`fragCoord`、`iResolution`
