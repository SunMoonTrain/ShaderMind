先看「示例」：一个蓝色的能量护盾，中间几乎透明，越靠边越亮，外面一圈淡淡的光，里面有往下流的纹路。单击 `4.0` 拖一拖，改边上亮得多集中。

护盾不用读图，整个是算出来的：一个圆，再叠几层透明度。它罩在角色身上（贴物体），后面的角色和场景要透得出来，所以这一节也保留透明度。

## 越靠边越亮

玻璃球、肥皂泡的边看起来比中间亮：越往边上，视线穿过的那层越厚。护盾也照这样画，rim 从球心的 0 升到边上的 1：

```glsl
float rim = pow(clamp(length(p) / 0.8, 0.0, 1.0), 4.0);
```

`length(p) / 0.8` 在球心是 0、边上是 1，clamp 把球外的部分夹在 1。`pow(x, 4.0)` 是 x 的 4 次方：中间一大片都很小，快到边上才猛地升上去，次数越大，亮的那圈越窄。下图横轴是到球心的距离（0 到 0.8），三条线从下往上依次是 4 次方、2 次方、1 次方：

```figure 320x140
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴距离 0 到 0.8，纵轴 rim 从 -0.05 到 1.05
    float x = uv.x;
    float y = uv.y * 1.1 - 0.05;
    float px = 1.1 / iResolution.y;
    vec3 col = vec3(0.09, 0.10, 0.12);
    col = mix(col, vec3(0.35), smoothstep(1.5 * px, 0.0, min(abs(y), abs(y - 1.0))));
    // 斜率大的地方线会变细：竖直距离除以 sqrt(1 + 斜率²)，换成到线的距离
    float slope = iResolution.x / iResolution.y * 1.1;
    float r1 = x;
    float r2 = x * x;
    float r4 = x * x * x * x;
    float d1 = abs(y - r1) / sqrt(1.0 + pow(1.0 / slope, 2.0));
    float d2 = abs(y - r2) / sqrt(1.0 + pow(2.0 * x / slope, 2.0));
    float d4 = abs(y - r4) / sqrt(1.0 + pow(4.0 * x * x * x / slope, 2.0));
    col = mix(col, vec3(0.4, 0.5, 0.6), smoothstep(2.5 * px, 0.0, d1));
    col = mix(col, vec3(0.3, 0.7, 1.0), smoothstep(2.5 * px, 0.0, d2));
    col = mix(col, vec3(0.85, 0.95, 1.0), smoothstep(2.5 * px, 0.0, d4));
    fragColor = vec4(col, 1.0);
}
```

透明度是球里一点底子再加上 rim：`inside * (0.1 + 0.8 * rim)`，inside 是圆的形状（第 2 级）。颜色也按 rim 混，中间偏蓝、边上偏白。

## 外面一圈光

球外再加一圈淡光，就是第 2 级的外发光：`glow = exp(-12.0 * max(d, 0.0))`。球里、球外各算一份透明度，加起来：

```glsl
float a = inside * (0.1 + 0.8 * rim) + (1.0 - inside) * glow * 0.6;
```

## 里面的纹路在流

纹路是第 5 级的分形噪声：smoothstep 取 0.5 到 0.75 那一段，变成一条条亮带。噪声的坐标加上随时间变的偏移，纹路就流起来，和第 3 级的 uv 滚动一样：

```glsl
float flow = smoothstep(0.5, 0.75, fbm(p * 3.0 + vec2(0.0, iTime * 0.5)));
```

y 加上 iTime，取色点往上走，纹路就往下流。flow 也加进球里那份透明度。下面三格从左到右：只有 rim、加上外圈光、再加上纹路：

```figure 300x100
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：只有 rim、加上外圈光、再加上纹路
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 local = vec2(fragCoord.x - k * cw, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    float px = 2.0 / iResolution.y;
    float d = sdCircle(p, 0.8);
    float inside = smoothstep(px, -px, d);
    float rim = pow(clamp(length(p) / 0.8, 0.0, 1.0), 4.0);
    float glow = exp(-12.0 * max(d, 0.0));
    float flow = smoothstep(0.5, 0.75, fbm(p * 3.0));
    vec3 col = mix(vec3(0.2, 0.6, 1.0), vec3(0.85, 0.95, 1.0), rim);
    float a = inside * (0.1 + 0.8 * rim);
    if (k > 0.5) a += (1.0 - inside) * glow * 0.6;
    if (k > 1.5) a += inside * 0.3 * flow;
    fragColor = vec4(col, a);
}
```

## 这一节的练习

三道填空依次是：越靠边越亮、外面一圈光、里面流动的纹路。挑战是护盾挨打：从打中的地方荡开一圈波纹。
