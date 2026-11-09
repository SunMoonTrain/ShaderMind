做一个霓虹灯管弯成的圆角矩形：粉色的光晕，白色的灯管芯。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，画面中心是 (0, 0)
- 圆角矩形：中心 (0, 0)，半宽 0.6、半高 0.25，圆角半径 0.1（整体大小不变），距离记作 d，用文件开头的 `sdBox` 算
- 灯管：离边不超过 0.015 的细线，「离灯管多远」是 `ring = abs(d) - 0.015`
- 光晕：`glow = exp(-12.0 * max(ring, 0.0))`，颜色 `vec3(1.0, 0.25, 0.6)`，加到底色 `vec3(0.03, 0.02, 0.06)` 上
- 灯管芯：最后用 `mix` 把灯管本身盖成白色 `vec3(1.0)`，形状 = `smoothstep(px, -px, ring)`，其中 `float px = 2.0 / min(iResolution.x, iResolution.y);`
- 可用的输入：`fragCoord`、`iResolution`
