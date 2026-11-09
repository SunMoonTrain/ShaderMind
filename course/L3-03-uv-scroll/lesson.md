先看「示例」：一张金色的卡片，每隔一会儿有一道斜着的亮光从左扫到右。单击 `iTime / 2.0` 里的 `2.0` 拖一拖，扫光的间隔跟着变。

## 让图案动起来：从坐标里减去走过的路

一个图案 f(x) 想往右挪 a，就换成 f(x − a)：原来在 x = 0 的样子，现在出现在 x = a 的地方。让 a 随时间变大，图案就一直往右走：

$$
f(x - v\,t)
$$

v 是每秒走多远，叫**速度**。往左走就把减号换成加号；往上、往下走就对 y 做同样的事。在游戏引擎里这一招常叫 uv 滚动：给贴图坐标加上一个随时间变的偏移。

下面四格是 `0.5 + 0.5 * sin((p.x - 0.3 * t) * 12.0)` 在 t = 0、0.5、1、1.5 秒时的样子，红点跟着同一条亮纹，每秒往右走 0.3：

```figure 320x90
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格，第 i 格画 t = 0.5 × i 秒时的条纹
    float w = iResolution.x / 4.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(w, iResolution.y)) / min(w, iResolution.y);
    float px = 2.0 / min(w, iResolution.y);
    float t = 0.5 * i;
    float stripes = 0.5 + 0.5 * sin((p.x - 0.3 * t) * 12.0);
    vec3 col = mix(vec3(0.10, 0.12, 0.18), vec3(0.35, 0.65, 0.95), stripes);
    // 红点跟着 t = 0 时 x ≈ 0.13 的那条亮纹走
    vec2 c = vec2(0.1309 + 0.3 * t, -0.75);
    col = mix(col, vec3(1.0, 0.3, 0.3), smoothstep(px, -px, length(p - c) - 0.08));
    // 格子之间的分隔线
    col = mix(col, vec3(0.3), step(local.x, 1.0));
    fragColor = vec4(col, 1.0);
}
```

sin 本来就一遍遍重复，所以条纹会没完没了地流过去。传送带、水流、能量条里流动的纹路，都是这样做的。

## 流光：一条扫过去的亮带

流光是一条亮带从一边扫到另一边，过一会儿再扫一次。拆开是三件事：

1. **亮带在哪**：用上一节的 fract，让位置每 T 秒从头扫一遍：`pos = fract(iTime / T) * 范围 - 范围的一半`。范围比卡片宽，亮带有一段时间在卡片外面，看起来就是两次扫光之间的停顿
2. **亮带的样子**：一条斜线，线上的点满足 $x - 0.5y = \text{pos}$（像「/」那样往右上倒）；离线越近越亮：`smoothstep(0.15, 0.0, abs(p.x - 0.5 * p.y - pos))`
3. **只亮在卡片上**：亮带乘上卡片的形状，再**加**到颜色上（光是加上去的，第 2 级讲过）

下图横轴是时间（0 到 4 秒），纵轴是亮带的位置 pos（T = 2，范围 3），灰色横带是亮带照得到卡片的范围（pos 在 −0.9 到 0.9 左右）。亮带走在灰带里时才看得见，走在外面就是停顿：

```figure 320x150
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴时间从 -0.2 到 4.2 秒，纵轴位置从 -1.8 到 1.8
    vec2 p = vec2(uv.x * 4.4 - 0.2, uv.y * 3.6 - 1.8);
    vec2 px = vec2(4.4, 3.6) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 灰带：亮带照得到卡片的范围
    col = mix(col, vec3(0.17, 0.19, 0.24), step(abs(p.y), 0.9));
    // pos = 0 那条横线，每隔 2 秒一条竖线
    float lines = min(abs(p.y) / px.y, abs(p.x - 2.0 * floor(p.x / 2.0 + 0.5)) / px.x);
    col = mix(col, vec3(0.35), smoothstep(1.5, 0.0, lines));
    // pos = fract(t / 2) × 3 − 1.5，斜率是 1.5：竖直距离按斜率换算成到线的像素距离
    float pos = fract(p.x / 2.0) * 3.0 - 1.5;
    float dist = abs(p.y - pos) / length(vec2(1.5 * px.x, px.y));
    col = mix(col, vec3(1.0, 0.8, 0.3), smoothstep(3.0, 0.0, dist) * step(0.0, p.x) * step(p.x, 4.0));
    fragColor = vec4(col, 1.0);
}
```

下面四格是示例在 t = 0.6、0.9、1.2、1.5 秒时的样子：

```figure 320x80
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格：t = 0.6、0.9、1.2、1.5 秒
    float w = iResolution.x / 4.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(w, iResolution.y)) / min(w, iResolution.y);
    float px = 2.0 / min(w, iResolution.y);
    float t = 0.6 + 0.3 * i;
    float card = smoothstep(px, -px, sdBox(p, vec2(0.7, 0.45) - 0.08) - 0.08);
    float pos = fract(t / 2.0) * 3.0 - 1.5;
    float band = smoothstep(0.15, 0.0, abs(p.x - 0.5 * p.y - pos));
    vec3 col = mix(vec3(0.08, 0.09, 0.12), vec3(0.85, 0.65, 0.25), card);
    col += vec3(1.0, 0.95, 0.8) * band * card * 0.7;
    // 格子之间的分隔线
    col = mix(col, vec3(0.3), step(local.x, 1.0));
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

三道填空依次是：让竖条纹往右流、算出流光每一刻在哪、画出斜着的亮带。挑战是一枚金币上的流光。
