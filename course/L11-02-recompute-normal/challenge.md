从零写一片水面：两道波斜着交叉，波峰有明暗和高光。

- 高度：`height(p) = 0.03 * sin(p.x * 14.0 + p.y * 9.0 + iTime * 2.0) + 0.02 * sin(p.x * -11.0 + p.y * 20.0 + iTime * 2.7)`
- 坡度：步长 0.01，往右、往上各挪一步，用 `pos.xy` 算
- 顶点沿法线走 `height(pos.xy)`；法线减去右方向 `vec3(1.0, 0.0, 0.0)` 乘横坡、上方向 `vec3(0.0, 1.0, 0.0)` 乘竖坡，再 normalize
- 平面两面都看得到：上颜色时背面用 `-normal`
- 颜色：`vec3(0.08, 0.35, 0.55) * (0.25 + 0.75 * diff)`，diff 是漫反射；再加上高光，60 次方，乘 0.7
- `mainVertex` 和 `mainSurface` 都要写
- 可用的输入：`pos`、`normal`、`gl_FrontFacing`、`iCameraPos`、`iLightDir`、`iTime`
