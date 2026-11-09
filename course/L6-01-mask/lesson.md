先看「示例」：画面从场景切到砖墙、再切回来，中间是一个越长越大、又缩回去的圆。单击 `3.0` 拖一拖，改一轮多久。

## 遮罩：上面那层露出多少

合成两层画面，最基本的写法是第 1 级就学过的 mix：

```glsl
vec3 col = mix(底层, 上层, mask);
```

mask 是每个像素一个 0 到 1 的数：0 的地方只看得见底层，1 的地方只看得见上层，中间按比例混。这个数叫**遮罩**（mask）。前面几级算出来的形状（smoothstep 出来的 0 到 1）、渐变、噪声，都能拿来当遮罩。

这一节用两张图：iChannel0 是场景（底层），iChannel1 是砖墙（上层，铺成 2×2）。下面三格是同一个进度下，三种遮罩合出来的样子：从左到右的擦除、从中间长大的圆、按噪声溶解：

```figure 330x110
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
    // 横着分成三格，进度都是 0.5
    float w = iResolution.x / 3.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = texture(iChannel1, uv * 2.0).rgb;
    float progress = 0.5;
    float mask;
    if (k < 0.5) mask = smoothstep(progress + 0.05, progress - 0.05, uv.x);
    else if (k < 1.5) mask = smoothstep(0.37, 0.33, length(uv - 0.5));
    else mask = smoothstep(-0.02, 0.02, progress - fbm(uv * 5.0));
    vec3 col = mix(a, b, mask);
    // 格子之间的分隔线
    col = mix(col, vec3(0.1), step(local.x, 1.0) * step(0.5, k));
    fragColor = vec4(col, 1.0);
}
```

## 遮罩怎么组合

- 相乘 `m1 * m2`：两个都是 1 的地方才是 1，「都要」（交集）
- 取大 `max(m1, m2)`：有一个是 1 就是 1，「有一个就行」（并集）
- 反过来 `1.0 - m`：露出的和藏起来的对调

## 转场：让遮罩随时间推进

游戏里换场景、切画面的转场，就是让遮罩随时间从全是 0 走到全是 1。progress 用第 3 级的 fract 从 0 走到 1：

- 擦除：一条线从左扫到右，线左边是 1：`smoothstep(progress + 0.05, progress - 0.05, uv.x)`
- 圆形：圆从中间长大，圆里是 1：`smoothstep(r + 0.02, r - 0.02, length(uv - 0.5))`
- 溶解：分形噪声 n 低的地方先露出来，`smoothstep(-0.02, 0.02, progress - n)`：progress 一点点涨，超过谁，谁就换成上层

## 这一节的练习

三道填空依次是：从左到右的擦除、从中间长大的圆、按噪声溶解。挑战是带着一圈火光的溶解转场，像画面被一块块烧掉。
