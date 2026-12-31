做一个从上往下溶解的球：先从头顶烧起，一路烧到脚下，再慢慢长回来。

- 判断用的数：`field = 0.6 * fbm3(pos * 6.0) + 0.4 * (0.5 - pos.y)`，越靠上越小，所以先没
- 进度：`progress = 0.35 - 0.35 * cos(iTime * 0.8)`
- `d = field - progress`，小于 0 的丢掉
- 打光：正面用 `normal`，背面用 `-normal`，`col = vec3(0.35, 0.5, 0.75) * (0.2 + 0.8 * diff)`；背面再乘 0.3
- 烧着的边：`edge = smoothstep(0.05, 0.0, d)`，按它混上 `vec3(1.0, 0.6, 0.2)`，放在最后
- `fbm3` 在文件开头，直接调用
- 可用的输入：`pos`、`normal`、`gl_FrontFacing`、`iLightDir`、`iTime`
