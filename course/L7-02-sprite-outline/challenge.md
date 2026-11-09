做「选中」的高亮：精灵外面一圈金色描边，描边一明一暗地呼吸。这一节保留透明度，描边外面要留成透明的。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`；精灵 `s = texture(iChannel0, uv)`，iChannel0 代替精灵，clamp
- 描边宽 3 个像素：`vec2 w = 3.0 / iResolution.xy;`
- around：八个点上精灵透明度最大的那个。上下左右四个各挪开 w；斜着四个 x、y 各挪 `w * 0.7071`
- 呼吸：`pulse = 0.6 + 0.4 * sin(iTime * 3.0)`，只乘在描边上
- 合成：描边色 `vec3(1.0, 0.85, 0.2)`；颜色 `mix(描边色, s.rgb, s.a)`；透明度 `max(s.a, around * pulse)`
- 输出：`fragColor = vec4(颜色, 透明度)`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
