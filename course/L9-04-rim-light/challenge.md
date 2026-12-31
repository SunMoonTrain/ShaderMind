做角色被选中时的提示：一个青灰色的圆环，轮廓上一圈金光，一明一暗地呼吸。

- 视线方向：`normalize(iCameraPos - pos)`
- 底色：`vec3(0.2, 0.32, 0.38)` 乘 `0.25 + 0.75 * diff`，diff 是漫反射
- 边缘光：`rim = pow(1.0 - max(dot(normal, view), 0.0), 2.5)`
- 呼吸：`pulse = 0.65 + 0.35 * sin(iTime * 4.0)`
- 把 `vec3(1.0, 0.75, 0.25) * rim * pulse * 1.4` 加到底色上
- 可用的输入：`pos`、`normal`、`iCameraPos`、`iLightDir`、`iTime`
