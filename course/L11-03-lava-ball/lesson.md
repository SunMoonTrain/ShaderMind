先看「示例」：一个坑坑洼洼的石球。单击 `0.25` 拖一拖，改起伏有多大。

最后一节把前面的合起来：3D 噪声决定形状，差分算出法线，漫反射打光，再让裂缝发亮。

## 噪声当高度

上一节的高度是 sin，换成 `fbm3`，就从水波变成了石头。噪声大约在 0 到 0.9 之间，减去 0.45，就有鼓的也有瘪的：

```glsl
float bump(vec3 p) {
    return 0.25 * (fbm3(p * 5.0) - 0.45);
}
```

## 球面上的右和上

平面上的右和上是固定的，球面上每一点都不一样，要自己造。**叉积** `cross(a, b)` 得到的方向和 a、b 都垂直。拿法线和竖直方向做叉积，就得到一个贴着表面的方向，再和法线做一次，得到另一个：

```glsl
vec3 side = normalize(cross(normal, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(side, normal);
```

两极那里法线本来就是竖直的，叉积是 0，要换一个方向来叉。题目里已经写好了。

有了这两个方向，坡度和法线的写法就和上一节一模一样：

```glsl
float h = bump(pos);
float ds = (bump(pos + side * e) - h) / e;
float du = (bump(pos + up * e) - h) / e;
normal = normalize(normal - side * ds - up * du);
```

## 上颜色时怎么知道凹凸

`mainVertex` 算出的 h 传不到 `mainSurface`，能传过去的只有改好的 `pos` 和 `normal`。好在球的半径是 0.5，沿法线推就是沿半径推，所以变形以后离球心的距离减去 0.5，就是当初推了多少：

```glsl
float h = length(pos) - 0.5;
```

h 小的地方是坑，涂上岩浆。下图从左到右：只有漫反射、按 h 看高低、坑里涂上岩浆：

```figure 345x115
float hash13(vec3 p) {
    vec3 p3 = fract(p * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

float valueNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float low = mix(
        mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
    float high = mix(
        mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
    return mix(low, high, u.z);
}

float fbm3(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
        value += amplitude * valueNoise3(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 3 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    vec3 q = n * 0.5;
    float h = 0.25 * (fbm3(q * 5.0) - 0.45);
    // 造两个贴着表面的方向，算坡度，倒法线
    vec3 s = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 u = cross(s, n);
    float ds = (0.25 * (fbm3((q + s * 0.01) * 5.0) - 0.45) - h) / 0.01;
    float du = (0.25 * (fbm3((q + u * 0.01) * 5.0) - 0.45) - h) / 0.01;
    vec3 m = normalize(n - s * ds - u * du);
    vec3 rock = vec3(0.35, 0.3, 0.28) * (0.15 + 0.85 * max(dot(m, l), 0.0));
    float hot = smoothstep(0.0, -0.05, h);
    col = rock * 1.6;
    if (k > 0.5) col = vec3(h * 8.0 + 0.5);
    if (k > 1.5) col = mix(rock, vec3(1.0, 0.35, 0.05), hot);
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 这一节的练习

三道填空依次是：用噪声推出凹凸、在球面上倒法线、给坑里涂岩浆。挑战是一个完整的熔岩球，岩浆一明一暗。
