先看「示例」：鱼一块块烧掉，烧着的地方有一圈火边，烧完了又从头再来。单击 `6.0` 拖一拖，改噪声的疏密：数越大，烧出来的洞越碎。

## 烧掉的地方变透明

第 6 级的转场是按噪声把场景一块块换成砖墙。精灵上的溶解是一样的道理，只是烧掉的地方不换成别的图，而是变透明：

```glsl
float n = fbm(uv * 6.0);                                 // 每个点什么时候烧到
float keep = smoothstep(-0.02, 0.02, n - progress);      // 还在是 1，烧掉了是 0
fragColor = vec4(s.rgb, s.a * keep);
```

progress 从 0 走到 1：噪声比它小的点先烧掉，大的后烧掉。透明度乘上 keep，烧掉的地方就透出背后的棋盘格。

## 烧着的边

离正在烧的那条线（n 等于 progress 的地方）越近越亮：`edge = smoothstep(0.08, 0.0, abs(n - progress))`。颜色往火光色混，`mix(s.rgb, 火光色, edge)`。

透明度要用 keep 和 edge 里大的，`s.a * max(keep, edge)`：线两边都发光，刚烧掉的那一侧也留着一圈火边，不然火边只剩一半。最后都乘上精灵自己的透明度 s.a，火只在精灵上烧，精灵外面还是透明的。

下面三格从左到右，progress 依次是 0.3、0.5、0.7：

```figure 300x100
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
    // 横着分成三格，progress 依次是 0.3、0.5、0.7
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec4 s = texture(iChannel0, uv);
    float progress = 0.3 + 0.2 * k;
    float n = fbm(uv * 6.0);
    float keep = smoothstep(-0.02, 0.02, n - progress);
    float edge = smoothstep(0.08, 0.0, abs(n - progress));
    vec3 col = mix(s.rgb, vec3(1.0, 0.5, 0.1), edge);
    fragColor = vec4(col, s.a * max(keep, edge));
}
```

## 这一节的练习

两道填空依次是：烧掉的地方变透明、加上烧着的边。挑战是从头往尾烧过去的溶解，火边里亮外暗。
