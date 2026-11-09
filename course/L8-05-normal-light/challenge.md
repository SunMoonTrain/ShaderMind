做一支火把照亮砖墙：暖色的光沿着「8」字形的路线绕着墙走，一闪一闪，没照到的地方是暗蓝色。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`
- 墙：颜色 `albedo = texture(iChannel0, uv).rgb`；法线 `n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0)`；两张图都是 repeat
- 火把的位置：`light = vec2(0.5 + 0.3 * cos(iTime * 0.8), 0.5 + 0.25 * sin(iTime * 1.6))`，比墙面高 0.25
- 漫反射：`l = normalize(vec3(light - uv, 0.25))`，`diff = max(dot(n, l), 0.0)`
- 衰减：`fall = 1.0 / (1.0 + 12.0 * 到火把的距离²)`
- 闪烁：`flicker = 0.85 + 0.15 * sin(iTime * 17.0)`
- 颜色：`albedo * (vec3(0.06, 0.07, 0.12) + vec3(1.0, 0.75, 0.45) * diff * fall * flicker)`
- 输出：`fragColor = vec4(颜色, 1.0)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
