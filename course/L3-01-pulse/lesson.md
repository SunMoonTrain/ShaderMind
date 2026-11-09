先看「示例」：一个圆一会儿大一会儿小，像在呼吸。单击代码里的 `3.0` 拖一拖，呼吸跟着变快变慢；工具栏的「暂停」能停住画面，「归零」让时间从 0 重新算。

## iTime：从开始到现在过了几秒

前两级的画面都是静止的：每个像素的颜色只由它的位置决定。`iTime` 是程序每一帧替你传进来的「从开始运行到现在的秒数」。让大小、颜色、位置跟着它算，画面就动起来了。

下面四格从左到右是示例在 t = 0、0.5、1、1.5 秒时的样子：

```figure 320x100
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格，第 i 格画 t = 0.5 × i 秒时的样子
    float w = iResolution.x / 4.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(w, iResolution.y)) / min(w, iResolution.y);
    float px = 2.0 / min(w, iResolution.y);
    float t = 0.5 * i;
    float r = 0.4 + 0.1 * sin(t * 3.0);
    vec3 col = mix(vec3(0.06, 0.07, 0.10), vec3(0.95, 0.45, 0.35), smoothstep(px, -px, sdCircle(p, r)));
    // 格子之间的分隔线
    col = mix(col, vec3(0.3), step(local.x, 1.0));
    fragColor = vec4(col, 1.0);
}
```

光有 iTime 还不够：它一直在变大，直接拿来当半径，圆会一直长下去。呼吸要的是一个来回摆的数。

## sin：在 −1 和 1 之间来回摆

$\sin(t)$ 从 0 出发，升到 1，回到 0，降到 −1，再回到 0，然后一遍遍重复。走完一个来回要 $2\pi \approx 6.28$ 秒，这段时间叫一个**周期**。

下图横轴是 t，从 0 到 4π，竖线每隔 π 一条；蓝线是 sin(t)，橙线是 0.5 + 0.5·sin(t)：

```figure 320x150
// 到曲线的像素距离：竖直距离按斜率换算，陡的地方线不会变细
float curve(vec2 p, vec2 px, float y, float slope) {
    float dist = abs(p.y - y) / length(vec2(slope * px.x, px.y));
    return smoothstep(3.0, 0.0, dist);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴 t 从 -0.3 到 13.1，纵轴从 -1.3 到 1.3
    vec2 p = vec2(uv.x * 13.4 - 0.3, uv.y * 2.6 - 1.3);
    vec2 px = vec2(13.4, 2.6) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 浅灰：1 和 -1 两条横线、每隔 π 一条竖线；亮一点的灰：两条轴
    float lines = min(abs(abs(p.y) - 1.0) / px.y, abs(p.x - 3.14159 * floor(p.x / 3.14159 + 0.5)) / px.x);
    col = mix(col, vec3(0.2), smoothstep(1.5, 0.0, lines));
    col = mix(col, vec3(0.35), smoothstep(1.5, 0.0, min(abs(p.y) / px.y, abs(p.x) / px.x)));
    float on = step(0.0, p.x);
    col = mix(col, vec3(0.3, 0.75, 1.0), curve(p, px, sin(p.x), cos(p.x)) * on);
    col = mix(col, vec3(1.0, 0.6, 0.2), curve(p, px, 0.5 + 0.5 * sin(p.x), 0.5 * cos(p.x)) * on);
    fragColor = vec4(col, 1.0);
}
```

## 换范围：中间值加幅度

sin 在 −1 和 1 之间。乘上幅度 a，再加上中间值 c，就在 c − a 和 c + a 之间来回：

$$
v = c + a \sin(t)
$$

- `0.5 + 0.5 * sin(iTime)`：在 0 和 1 之间，适合当亮度
- `0.4 + 0.1 * sin(iTime)`：在 0.3 和 0.5 之间，示例的半径就是这样摆的

## 换快慢：乘一个数

`sin(iTime * w)` 里的 w 越大，摆得越快。一个周期有多长：

$$
T = \frac{2\pi}{w}
$$

反过来，想要周期正好是 T 秒，就写 `sin(iTime * 6.2832 / T)`。比如周期 2 秒，就是 `sin(iTime * 3.1416)`。

## 换先后：减一个数

`sin(iTime * w - φ)` 和 `sin(iTime * w)` 摆法一样，只是晚一点才到最高点，φ 叫**相位**。让相位跟着位置变，比如等于离中心的距离乘一个数，那离中心越远的地方就越晚变亮，看起来就是一圈圈往外走的波纹。

> 从这一级起画面会动。判定在 0.37、1.23、2.71、4.19 秒各画一帧，和目标逐帧比，四帧都对上才算过；快慢、起点、方向错了都对不上。

## 这一节的练习

三道填空依次是：让灯的亮度在 0 和 1 之间来回、让半径按 2 秒的周期呼吸、让波纹从中心往外走。挑战是一盏呼吸灯：光晕一会儿收窄一会儿散开。
