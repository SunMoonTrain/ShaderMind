做一个完整的立体护盾：轮廓发亮，里面有往上流的纹路，每 2 秒在正面偏右上的地方挨一下，荡开一圈越来越淡的波纹。

- 法线：背面翻过来，`n = gl_FrontFacing ? normal : -normal`
- 轮廓：`rim = pow(1.0 - max(dot(n, view), 0.0), 2.0)`
- 纹路：`flow = smoothstep(0.45, 0.65, fbm3(pos * 6.0 - vec3(0.0, iTime * 0.6, 0.0)))`
- 打中的地方：`hit = normalize(vec3(0.3, 0.4, -0.8)) * 0.5`；过了多久：`since = fract(iTime / 2.0) * 2.0`
- 波纹：`ring = smoothstep(0.05, 0.0, abs(length(pos - hit) - since * 0.7)) * exp(-1.2 * since)`
- 颜色：`mix(vec3(0.15, 0.5, 1.0), vec3(0.85, 0.97, 1.0), max(rim, ring))`
- 不透明度：`0.08 + 0.7 * rim + 0.2 * flow + ring`；背面再乘 0.4
- `fbm3` 在文件开头，直接调用
- 可用的输入：`pos`、`normal`、`gl_FrontFacing`、`iCameraPos`、`iTime`
