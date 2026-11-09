做一片流动的岩浆：自己写一个值噪声，再上色。

- 坐标：`vec2 uv = fragCoord / iResolution.xy;`
- 值噪声 noise(p)：`i = floor(p)`、`f = fract(p)`；四个角的随机数 a、b、c、d 分别是 `hash12` 在 i、i + (1, 0)、i + (0, 1)、i + (1, 1) 上的值；权重 `u = f * f * (3.0 - 2.0 * f)`；先按 u.x 把 a、b 和 c、d 各混一次，再按 u.y 把两个结果混起来
- 噪声的坐标：`uv * 4.0` 再加上 `vec2(iTime * 0.3, -iTime * 0.5)`（取色点往右下挪，起伏往左上漂）
- 上色：噪声的值记作 n，颜色 = `mix(vec3(0.15, 0.0, 0.0), vec3(1.0, 0.45, 0.05), smoothstep(0.3, 0.7, n))`
- 哈希用文件开头的 `hash12`
- 可用的输入：`fragCoord`、`iResolution`、`iTime`
