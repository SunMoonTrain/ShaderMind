先看「示例」：一块大理石，浅色的底上弯弯曲曲的纹路。单击 `6.0` 拖一拖，改纹路扭得多厉害。

值噪声的亮处、暗处常常正好落在格点上，仔细看能看出一格一格的方块感。梯度噪声（柏林噪声就是这一类，Ken Perlin 发明的）换了个思路：格点上放的不是一个数，而是一个**随机方向**。

## 格点上放方向

- 方向：`hash22(格点) * 2.0 - 1.0`，两个 −1 到 1 的数组成一个向量。这一节叫它梯度（gradient）
- 每个角算一个数：这个角的方向，点乘「从这个角指到这个像素」的偏移。左下角的偏移是 f，右下角是 f − (1, 0)，左上角是 f − (0, 1)，右上角是 f − (1, 1)
- 最后和值噪声一样，按 `u = f * f * (3.0 - 2.0 * f)` 把四个数先左右、再上下混起来

点乘的意思是：像素顺着这个角的方向走了多远，顺着走是正的，反着走是负的，正好在格点上是 0。所以梯度噪声在每个格点上都是 0，亮处暗处长在格子中间、斜着连成一片，看不出格子。结果大约在 −1 到 1 之间，显示的时候常换到 0 到 1：`0.5 + 0.5 * n`。

下图左边是值噪声，右边是梯度噪声，橙线是格线：左边的亮暗常常卡在格点上，右边的格点上都是中间的灰：

```figure 320x160
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格，每格横竖各 5 个格子
    float w = iResolution.x / 2.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 p = local / w * 5.0;
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float v;
    if (k < 0.5) {
        // 左：值噪声
        v = mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
    } else {
        // 右：梯度噪声，换到 0 到 1
        float a = dot(hash22(i) * 2.0 - 1.0, f);
        float b = dot(hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
        float c = dot(hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
        float d = dot(hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0, f - vec2(1.0, 1.0));
        v = 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }
    vec3 col = vec3(v);
    // 橙线：格线（离最近的整数多远，换成像素）
    vec2 g = abs(f - floor(f + 0.5)) * w / 5.0;
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(1.2, 0.2, min(g.x, g.y)) * 0.8);
    // 两格之间的分隔线
    col = mix(col, vec3(0.9, 0.3, 0.3), step(local.x, 1.0) * k);
    fragColor = vec4(col, 1.0);
}
```

## 用噪声扭别的东西：大理石

噪声除了直接当亮度，更常见的用法是**拿去扭别的东西**（和第 4 级的扭曲是一个思路）。比如本来笔直的条纹 `sin(p.x * 10.0)`，把噪声加进相位里，条纹就弯成了大理石、木纹：

```glsl
float v = 0.5 + 0.5 * sin(p.x * 10.0 + noise(p) * 6.0);
```

噪声乘的数越大，纹路扭得越厉害。

## 这一节的练习

两道填空依次是：在格点上取随机方向、算出四个角的点乘。挑战是从零写梯度噪声，做一块大理石。写完的梯度噪声会放进公共函数库，叫 `gradientNoise`。
