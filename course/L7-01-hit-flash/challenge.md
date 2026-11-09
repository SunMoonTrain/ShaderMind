做敌人挨打的反馈：每 2 秒挨一下打，猛地左右抖一下、整个闪红，再很快退回原样。这一节保留透明度，精灵四周要留成透明的。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`
- 挨打之后过了多久：`since = fract(iTime / 2.0) * 2.0`
- 抖：只左右抖，取色点的 x 加上 `0.03 * sin(since * 30.0) * exp(-4.0 * since)`
- 精灵：用抖过的坐标读，`s = texture(iChannel0, 抖过的坐标)`；iChannel0 代替精灵，clamp
- 闪红：`flash = exp(-5.0 * since)`，颜色 `mix(s.rgb, vec3(1.0, 0.25, 0.25), flash)`
- 输出：`fragColor = vec4(颜色, s.a)`，透明度照精灵原样
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
