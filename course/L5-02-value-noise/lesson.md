先看「示例」：一片缓缓往上流的、像岩浆一样的明暗起伏。单击 `5.0` 拖一拖，起伏变密变疏。

上一节的随机是一格一格的，格子边上一刀切。自然界的「随机」——云、烟、地形——是连成一片、慢慢起伏的。值噪声就是把格子随机抹平。

## 只在格点上随机，中间插值

把随机数只放在**格点**上（格子的四个角，坐标是整数），格子中间的地方，按离四个角的远近把四个随机数混起来：

- `i = floor(p)` 是左下角的格点，`f = fract(p)` 是在格子里的位置（0 到 1）
- 四个角的随机数：a 在 i，b 在 i + (1, 0)，c 在 i + (0, 1)，d 在 i + (1, 1)
- 先左右混：下边 `mix(a, b, u.x)`、上边 `mix(c, d, u.x)`；再把这两个上下混

$$
\text{noise} = \text{mix}\big(\text{mix}(a, b, u_x),\ \text{mix}(c, d, u_x),\ u_y\big)
$$

## 权重要平滑

直接拿 f 当权重 u（线性插值），每过一条格线，斜率就突然一变，能看出一道道折痕。把权重换成两头平的曲线，折痕就没了：

$$
u = f^2\,(3 - 2f)
$$

这就是 `smoothstep(0.0, 1.0, f)`，第 1 级的那条 S 形曲线。下图是一维的样子：灰点是格点上的随机数，橙线直接连起来，蓝线用平滑的权重连起来：

```figure 320x150
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴 x 从 -0.15 到 4.15，纵轴从 -0.15 到 1.15
    vec2 p = vec2(uv.x * 4.3 - 0.15, uv.y * 1.3 - 0.15);
    vec2 px = vec2(4.3, 1.3) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 每个整数 x 一条竖线
    col = mix(col, vec3(0.22), smoothstep(1.5, 0.0, abs(p.x - floor(p.x + 0.5)) / px.x));
    float i = floor(p.x);
    float f = fract(p.x);
    float a = hash12(vec2(i, 0.0));
    float b = hash12(vec2(i + 1.0, 0.0));
    float u = f * f * (3.0 - 2.0 * f);
    float on = step(0.0, p.x) * step(p.x, 4.0);
    // 到两条线的像素距离：竖直距离按斜率换算，直线的斜率是 b - a，平滑曲线是 (b - a) · 6f(1 - f)
    float dLine = abs(p.y - mix(a, b, f)) / length(vec2((b - a) * px.x, px.y));
    float dSmooth = abs(p.y - mix(a, b, u)) / length(vec2((b - a) * 6.0 * f * (1.0 - f) * px.x, px.y));
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(2.5, 0.5, dLine) * on);
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(2.5, 0.5, dSmooth) * on);
    // 灰点：格点上的随机数
    float k = floor(p.x + 0.5);
    float r = length((p - vec2(k, hash12(vec2(k, 0.0)))) / px);
    col = mix(col, vec3(0.85), smoothstep(4.0, 3.0, r) * step(0.0, k) * step(k, 4.0));
    fragColor = vec4(col, 1.0);
}
```

下图左边是一格一个随机数，右边是值噪声，格子一样大：

```figure 320x160
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格，每格横竖各 6 个格子
    float w = iResolution.x / 2.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 p = local / w * 6.0;
    vec2 i = floor(p);
    vec2 f = fract(p);
    float v = hash12(i);
    if (k > 0.5) {
        float b = hash12(i + vec2(1.0, 0.0));
        float c = hash12(i + vec2(0.0, 1.0));
        float d = hash12(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        v = mix(mix(v, b, u.x), mix(c, d, u.x), u.y);
    }
    vec3 col = vec3(v);
    // 两格之间的分隔线
    col = mix(col, vec3(0.9, 0.3, 0.3), step(local.x, 1.0) * k);
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

三道填空依次是：取四个角的随机数、换成平滑的权重、把四个数混起来。挑战是从零写一个值噪声，做一片流动的岩浆。写完的值噪声会放进公共函数库，叫 `valueNoise`，后面的节直接调用。
