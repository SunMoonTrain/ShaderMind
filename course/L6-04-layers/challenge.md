做游戏里「被选中的卡片」：卡面是竖着的渐变，一道流光扫过卡面，卡片外一圈一闪一闪的金光，最后一圈金色描边。

- 坐标：`vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`，`float px = 2.0 / min(iResolution.x, iResolution.y);`
- 卡片：中心 (0, 0)，半宽 0.55、半高 0.75，圆角半径 0.08（整体大小不变），距离记作 d，用文件开头的 `sdBox`；形状 `shape = smoothstep(px, -px, d)`
- 从下往上叠，顺序不能乱：
  1. 背景：`vec3(0.08, 0.09, 0.12)`
  2. 卡面（盖上去）：颜色 `mix(vec3(0.20, 0.25, 0.40), vec3(0.35, 0.30, 0.55), (p.y + 0.75) / 1.5)`，遮罩是 shape
  3. 流光（加，只在卡面上）：`pos = fract(iTime / 2.0) * 3.0 - 1.5`，`band = smoothstep(0.12, 0.0, abs(p.x + 0.5 * p.y - pos))`，加上 `vec3(0.6) * band * shape`
  4. 外发光（加，只在卡面外）：`pulse = 0.6 + 0.4 * sin(iTime * 3.0)`，加上 `vec3(1.0, 0.8, 0.3) * exp(-12.0 * max(d, 0.0)) * pulse * (1.0 - shape)`
  5. 描边（盖上去）：颜色 `vec3(1.0, 0.85, 0.4)`，遮罩 `smoothstep(px, -px, abs(d) - 0.012)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
