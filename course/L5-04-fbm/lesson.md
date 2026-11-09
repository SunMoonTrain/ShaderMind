先看「示例」：一片像云、又像地形的灰度图，大块的明暗上面还有细碎的小起伏。单击 `rough = 0.5` 里的数拖一拖，画面变糙变光滑。

## 一层太光滑

一层噪声只有一种大小的起伏，太光滑、太规整。山的轮廓、云的边缘是「大起伏上面有小起伏，小起伏上面还有更小的」。做法是把几层噪声叠起来：

- 第 1 层：原样，幅度 0.5
- 第 2 层：频率翻倍（坐标乘 2，起伏缩小一半），幅度减半（0.25）
- 第 3 层：频率再翻倍，幅度再减半……

$$
\text{fbm}(p) = \sum_{k=0}^{4} 0.5^{\,k+1}\ \text{noise}(2^k p)
$$

每一层叫一个八度（octave），叠起来的叫分形噪声（fBm，fractional Brownian motion，分数布朗运动）。下图把噪声当山的高度，从上到下是叠 1 层、2 层、5 层：

```figure 320x180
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

// 叠 n 层（n 不超过 5），再除以各层幅度之和，换到 0 到 1
float layers(vec2 p, int n) {
    float value = 0.0;
    float amplitude = 0.5;
    float total = 0.0;
    for (int i = 0; i < 5; i++) {
        if (i >= n) break;
        value += amplitude * valueNoise(p);
        total += amplitude;
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value / total;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 三行，从上到下是 1 层、2 层、5 层；每行里噪声是山的高度，山下面涂实
    float row = floor(uv.y * 3.0);
    float y = fract(uv.y * 3.0);
    int n = row > 1.5 ? 1 : (row > 0.5 ? 2 : 5);
    float h = layers(vec2(uv.x * 6.0, 0.37), n) * 0.9;
    float px = 3.0 / iResolution.y;
    vec3 col = mix(vec3(0.09, 0.10, 0.12), vec3(0.35, 0.55, 0.85), smoothstep(px, -px, y - h));
    // 行之间的分隔线
    col = mix(col, vec3(0.35), step(y, px));
    fragColor = vec4(col, 1.0);
}
```

## 用循环写

```glsl
float value = 0.0;
float amplitude = 0.5;
for (int i = 0; i < 5; i++) {
    value += amplitude * valueNoise(p);
    p *= 2.0;           // 频率翻倍
    amplitude *= 0.5;   // 幅度减半
}
```

`for` 循环把大括号里的几行重复 5 遍，i 从 0 数到 4。层数越多细节越多，但每多一层就要多算一遍噪声。幅度每层乘的数（这里是 0.5）越大，小起伏越明显，画面越糙。下面四格是叠 1、2、3、5 层的样子：

```figure 320x80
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

// 叠 n 层（n 不超过 5），再除以各层幅度之和，换到 0 到 1
float layers(vec2 p, int n) {
    float value = 0.0;
    float amplitude = 0.5;
    float total = 0.0;
    for (int i = 0; i < 5; i++) {
        if (i >= n) break;
        value += amplitude * valueNoise(p);
        total += amplitude;
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value / total;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格：叠 1、2、3、5 层
    float w = iResolution.x / 4.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    int n = k < 0.5 ? 1 : (k < 1.5 ? 2 : (k < 2.5 ? 3 : 5));
    vec3 col = vec3(layers(local / w * 4.0, n));
    // 格子之间的分隔线
    col = mix(col, vec3(0.9, 0.3, 0.3), step(local.x, 1.0) * step(0.5, k));
    fragColor = vec4(col, 1.0);
}
```

## 拿分形噪声做地图

把分形噪声当成海拔，按高低涂不同的颜色，就是一张随机地图：低的是海，往上是沙滩、草地、山。每一种颜色用 `smoothstep(边界 − 0.01, 边界 + 0.01, h)` 当权重盖上去，交界处有一两个像素的过渡，不会有锯齿。

## 这一节的练习

两道填空依次是：写出叠 5 层的循环、按海拔把地图分成海和陆地。挑战是一张有深海、浅海、沙滩、草地、雪山的随机地图。写完的分形噪声会放进公共函数库，叫 `fbm`。
