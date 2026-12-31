做一个熔岩球：黑色的石壳高高低低，低处露出岩浆，岩浆一明一暗。

- 起伏：`bump(p) = 0.25 * (fbm3(p * 5.0) - 0.45)`，写成一个函数
- 两个方向：`side = normalize(cross(normal, 参考方向))`，`up = cross(side, normal)`；参考方向一般用 `vec3(0.0, 1.0, 0.0)`，`abs(normal.y)` 不小于 0.9 时换成 `vec3(1.0, 0.0, 0.0)`
- 坡度：步长 0.01，沿 side、up 各挪一步；顶点沿法线走 `bump(pos)`；法线减去 `side * ds` 和 `up * du`，再 normalize
- 石壳：`vec3(0.22, 0.19, 0.2) * (0.2 + 0.8 * diff)`，diff 是漫反射
- 岩浆：`h = length(pos) - 0.5`，`hot = smoothstep(0.0, -0.05, h)`
- 岩浆的颜色：`mix(vec3(0.9, 0.15, 0.02), vec3(1.0, 0.75, 0.2), hot)`，乘上 `0.8 + 0.2 * sin(iTime * 3.0)`，按 hot 混到石壳上
- `fbm3` 在文件开头，直接调用
- 可用的输入：`pos`、`normal`、`iLightDir`、`iTime`
