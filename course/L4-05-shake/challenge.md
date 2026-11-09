做一个完整的受击震屏：每 1.2 秒挨一下，猛地一震再很快停下，边上不露馅。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`，画面左下角是 (0, 0)、右上角是 (1, 1)
- 放大留边：先以画面中心为准只取中间 85%，`st = (uv - 0.5) * 0.85 + 0.5`
- 节奏：每 1.2 秒挨一下，这一轮的进度 `t = fract(iTime / 1.2)`；强度 = (1 − t)²
- 晃动：`shake = vec2(sin(iTime * 53.0), sin(iTime * 37.0 + 2.0)) * 0.04 * 强度`
- 取色：`texture(iChannel0, st + shake).rgb`；iChannel0 是场景图，clamp
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
