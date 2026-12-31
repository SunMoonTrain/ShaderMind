先看「示例」：一个大理石球，纹路从一边穿到另一边。转到背后也找不到接缝。单击 `10.0` 拖一拖，改纹路有多乱。

## uv 上的噪声会穿帮

第 5 级的噪声吃的是二维坐标。拿 uv 喂给它，球上会出两个毛病：绕一圈回来，两头对不上，留下一条接缝；越靠近两极，一圈越短，噪声被挤成一条条放射的线。

位置 `pos` 没有这些毛病。把噪声想成一整块三维的石头，每个位置都有自己的数，球只是从里面切出来的一个面。下图左边按 uv 取，右边按位置取，看的是球的顶上：

```figure 340x170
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

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 2 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    // 从顶上往下看：把 z 和 y 对调，球顶转到正中间
    vec3 q = vec3(n.x, -n.z, n.y);
    vec2 uv = vec2(atan(q.x, -q.z) / 6.2832 + 0.5, asin(clamp(q.y, -1.0, 1.0)) / 3.1416 + 0.5);
    float value = k < 0.5 ? valueNoise3(vec3(uv * vec2(24.0, 12.0), 0.0)) : valueNoise3(q * 5.0);
    col = vec3(smoothstep(0.2, 0.8, value));
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 多一个方向，多一层

二维的格子有四个角，三维的格子是个小方块，有**八个角**。做法和第 5 级一样，只是多一步：

1. 靠前的四个角，照二维的办法混成一个数 low
2. 靠后的四个角（z 都加 1），同样混成一个数 high
3. 按 `u.z` 把 low 和 high 混起来

哈希也换成吃三维坐标的 `hash13`。

## 叠几层，再扭一扭

分形噪声的做法也没变：每层频率翻倍，幅度减半，加起来。

大理石的纹路是一条条的，所以先用 sin 画条纹，再拿噪声去**推**条纹的位置，直的就变弯了。这是第 4 级「先改坐标再取颜色」的老办法：

```glsl
float vein = sin(pos.x * 8.0 + fbm3(pos * 4.0) * 10.0);
```

## 这一节的练习

三道填空依次是：补上后面一层的四个角、叠成分形噪声、用噪声扭弯条纹。挑战是一个打了光的大理石球。写好的函数在公共函数库里叫 `valueNoise3` 和 `fbm3`，后面直接调用。
