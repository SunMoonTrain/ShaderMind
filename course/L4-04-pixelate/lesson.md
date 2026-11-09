先看「示例」：画面变成了一个个方块，像老游戏机的画面。单击 `8.0` 拖一拖，方块变大变小。

## 一格只取一个颜色

像素化要的是：一个方块里的所有像素显示同一个颜色。办法还是先改坐标：让一格里的所有像素都去**同一个点**取色。

`floor(x)` 是不超过 x 的最大整数（第 3 级的 fract 就是 x 减去它）。把坐标乘 n、取整、再除回去：

$$
\text{cell} = \frac{\lfloor \text{uv} \cdot n \rfloor}{n}
$$

uv 在 0 到 1/n 之间的像素都变成 0，在 1/n 到 2/n 之间的都变成 1/n……画面被切成 n × n 格，一格里取同一个点。

## 取格子的中心

`floor(uv * n) / n` 是格子左下角的坐标。取角上的颜色，取色点整体往左下偏了半格，画面看起来就往右上挪了半格（取色点和图走的方向相反，第 1 节讲过）；加 0.5 再除，取的就是格子中心：

```glsl
vec2 cell = (floor(uv * n) + 0.5) / n;
```

下图横轴是原来的坐标，纵轴是取色用的坐标（n = 5）：灰线是原样，橙色台阶是取左下角，蓝色台阶是取中心。蓝色的每一级都正好穿过灰线，不偏：

```figure 320x180
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴、纵轴都从 -0.1 到 1.1
    vec2 p = uv * 1.2 - 0.1;
    vec2 px = vec2(1.2) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 0 和 1 的横线、竖线
    vec2 g = min(abs(p), abs(p - 1.0)) / px;
    col = mix(col, vec3(0.3), smoothstep(1.5, 0.0, min(g.x, g.y)));
    float onX = step(0.0, p.x) * step(p.x, 1.0);
    float n = 5.0;
    // 灰：原样 y = x
    col = mix(col, vec3(0.55), smoothstep(2.5, 0.5, abs(p.y - p.x) / length(px)) * onX);
    // 橙：取左下角；蓝：取中心
    float corner = floor(p.x * n) / n;
    float center = (floor(p.x * n) + 0.5) / n;
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(2.5, 0.5, abs(p.y - corner) / px.y) * onX);
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(2.5, 0.5, abs(p.y - center) / px.y) * onX);
    fragColor = vec4(col, 1.0);
}
```

左边是原图，右边切成 16 × 16 格、每格取中心：

```figure 320x160
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格
    float w = iResolution.x / 2.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    if (i > 0.5) uv = (floor(uv * 16.0) + 0.5) / 16.0;
    vec3 col = texture(iChannel0, uv).rgb;
    // 两格之间的分隔线
    col = mix(col, vec3(0.1), step(local.x, 1.0) * i);
    fragColor = vec4(col, 1.0);
}
```

## 按屏幕像素定格子大小

n 是「画面横竖各分几格」，画面一变大，格子也跟着变大。游戏里通常要的是「每格 8 个屏幕像素」，那就直接用 fragCoord 算，最后再换成 0 到 1 的坐标：

```glsl
vec2 cell = (floor(fragCoord / 8.0) + 0.5) * 8.0 / iResolution.xy;
```

> 做像素风游戏时，贴图本身也常设成 nearest（Unity 里叫 Point）：放大时不在像素之间插值，边缘才是硬的。这一节的图是 linear，因为格子是我们在 shader 里自己取的。

## 这一节的练习

两道填空依次是：把画面切成 32 × 32 格、按 6 个屏幕像素一格。挑战是方块一会儿大一会儿小的像素化转场。
