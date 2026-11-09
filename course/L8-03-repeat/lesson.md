先看「示例」：深色底上铺满一屏的圆点，大小不一，一闪一闪的节奏也各不相同，像界面上的背景花纹、加载画面。单击 `6.0` 拖一拖，改横竖各分几格。

## 每一格一套小坐标

想画一屏的圆点，不用一个个画：把坐标乘 n 再取 fract，每一格都变成自己的 0 到 1，再减 0.5 让格子中心是 0：

```glsl
vec2 g = uv * 6.0;            // 横竖各 6 格
vec2 q = fract(g) - 0.5;      // 每一格里自己的坐标，中心是 0，四边是 ±0.5
```

在 q 上画一个圆，`length(q) - 0.3`，每一格就都有一个圆。第 3 级用 fract 做循环动画，这里是在空间上循环。注意 q 是按格子量的：一个像素在格子里的长度是 `6.0 / iResolution.y`，抗锯齿要用它。

## 每一格不一样

全都一样会很呆板。`floor(g)` 是格子编号：第几列、第几行，都是整数。拿它当种子取哈希，`h = hash12(floor(g))`，就是这一格自己的随机数（第 5 级：种子取整数格点，同一格永远是同一个数）。半径、颜色、节奏都能按 h 变。

下面三格从左到右：铺满一屏、半径按 h 变、颜色也按 h 变：

```figure 300x100
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三大格，每格里再铺 4×4 的小格
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec2 g = uv * 4.0;
    vec2 q = fract(g) - 0.5;
    float h = hash12(floor(g) + k * 10.0);
    float cpx = 4.0 / iResolution.y;
    float radius = 0.3;
    if (k > 0.5) radius = 0.1 + 0.3 * h;
    float shape = smoothstep(cpx, -cpx, length(q) - radius);
    vec3 tint = vec3(0.35, 0.55, 0.95);
    if (k > 1.5) tint = mix(vec3(0.95, 0.45, 0.35), vec3(0.35, 0.75, 0.95), h);
    vec3 col = mix(vec3(0.10, 0.11, 0.16), tint, shape);
    // 大格之间的分隔线
    col = mix(col, vec3(0.3), step(fragCoord.x - k * cw, 1.0) * step(0.5, k));
    fragColor = vec4(col, 1.0);
}
```

## 各自的节奏

一闪一闪的 sin 里加上一个每格不同的数，节奏就错开了：`0.5 + 0.5 * sin(iTime * 3.0 + h * 6.28318)`。h 在 0 到 1，乘 2π 就是在一整圈里随便错开。

## 这一节的练习

三道填空依次是：铺满一屏、每格的圆大小不一样、每格的节奏错开。挑战是界面背景：一屏圆角方块，各转各的，颜色各不相同。
