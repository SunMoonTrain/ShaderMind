以画面中心为准把砖墙缩小成 1/3，再让整面墙往左下滚。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`，画面左下角是 (0, 0)、右上角是 (1, 1)
- 取色：`texture(iChannel0, 取色坐标).rgb`；iChannel0 是砖墙，repeat
- 缩小：以画面中心为准缩成 1/3（横竖各铺 3 份）；t = 0 时，画面中心取的正好是图的中心 (0.5, 0.5)
- 滚动：整面墙每秒往左走 0.1、往下走 0.1（按画面的宽和高算）
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
