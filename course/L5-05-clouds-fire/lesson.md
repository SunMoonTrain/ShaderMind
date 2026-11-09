先看「示例」：左边是飘着云的天空，右边是一团往上蹿的火。单击 `0.48` 拖一拖，云变多变少。

噪声本身只是一片灰。好看的效果都是「噪声 + 一点形状 + 上色」。这一节直接调用公共函数库里的 `fbm`，做两个最常见的。

## 云：只留浓的地方

- 分形噪声随时间往一边漂：`fbm(p + vec2(iTime * 0.1, 0.0))`
- 不是处处都有云：用 smoothstep 把低的地方压成 0，高的地方平滑地升到 1，比如 `smoothstep(0.45, 0.75, n)`。第一个数越小，云越多
- 叠到天空上：`mix(天空, 白, 云)`；天空本身用 uv.y 做一个从下到上的渐变（第 1 级）

下图左边是原样的分形噪声，右边按 `smoothstep(0.45, 0.75, n)` 留下浓的地方，叠到天空上：

```figure 320x160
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
    // 左右两格，用同一片噪声
    float w = iResolution.x / 2.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    float n = fbm(uv * 3.0);
    vec3 col = vec3(n);
    if (k > 0.5) {
        vec3 sky = mix(vec3(0.45, 0.70, 0.95), vec3(0.15, 0.40, 0.85), uv.y);
        col = mix(sky, vec3(1.0), smoothstep(0.45, 0.75, n));
    }
    // 两格之间的分隔线
    col = mix(col, vec3(0.9, 0.3, 0.3), step(local.x, 1.0) * k);
    fragColor = vec4(col, 1.0);
}
```

## 火：往上卷，越往上越弱

- 噪声往**上**卷，竖直方向卷得快：`fbm(vec2(uv.x * 4.0, uv.y * 3.0 - iTime * 1.2))`
- 火的形状：底部最旺，往上变弱。噪声乘上 `1.0 - uv.y` 再乘 2，`flame = n * (1.0 - uv.y) * 2.0`，超过 1 的地方是火心
- 上色：按 flame 从暗到亮，依次过渡成黑、暗红、橙、亮黄。用三段 smoothstep 和 mix 搭一条色带：

```glsl
vec3 col = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.1, 0.4, flame));
col = mix(col, vec3(1.0, 0.45, 0.0), smoothstep(0.4, 0.7, flame));
col = mix(col, vec3(1.0, 0.9, 0.4), smoothstep(0.7, 1.0, flame));
```

下图是这条色带：横轴是 flame 从 0 到 1.2，底下的小竖线标出 0.1、0.4、0.7、1.0：

```figure 320x60
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float flame = uv.x * 1.2;
    vec3 col = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.1, 0.4, flame));
    col = mix(col, vec3(1.0, 0.45, 0.0), smoothstep(0.4, 0.7, flame));
    col = mix(col, vec3(1.0, 0.9, 0.4), smoothstep(0.7, 1.0, flame));
    // 刻度：离 0.1、0.4、0.7、1.0 最近的那个有几个像素
    float tick = min(min(abs(flame - 0.1), abs(flame - 0.4)), min(abs(flame - 0.7), abs(flame - 1.0))) / (1.2 / iResolution.x);
    col = mix(col, vec3(0.6), smoothstep(1.5, 0.5, tick) * step(uv.y, 0.3));
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

两道填空依次是：给云定浓淡、给火上色。挑战是一团篝火：火苗只在画面中间，越往上越窄，最后收成尖。
