先看「示例」：像雷达一样，一圈圈波纹从中心扩出去、越扩越淡，一圈消失的同时又有新的一圈冒出来。单击 `speed = 0.5` 里的数拖一拖，波纹变快变慢。

上一节的 sin 是来回摆：变大了再变小。很多动画要的是另一种节奏：从头走到尾，然后**从头再来**。

## fract：只留小数部分

`fract(x)` 是 x 的小数部分，也就是 x 减去不超过它的最大整数：

$$
\text{fract}(x) = x - \lfloor x \rfloor
$$

`fract(iTime)` 每一秒从 0 匀速涨到接近 1，然后跳回 0，一直这样重复。下图横轴是时间 t（0 到 3 秒），蓝线是 fract(t)：

```figure 320x130
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴 t 从 -0.2 到 3.2 秒，纵轴从 -0.2 到 1.2
    vec2 p = vec2(uv.x * 3.4 - 0.2, uv.y * 1.4 - 0.2);
    vec2 px = vec2(3.4, 1.4) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 0 和 1 两条横线，每隔 1 秒一条竖线
    float lines = min(min(abs(p.y), abs(p.y - 1.0)) / px.y, abs(p.x - floor(p.x + 0.5)) / px.x);
    col = mix(col, vec3(0.3), smoothstep(1.5, 0.0, lines));
    // fract(t) 的斜率是 1：竖直距离除以 length(px) 换算成到线的像素距离
    float dist = abs(p.y - fract(p.x)) / length(px);
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(3.0, 0.0, dist) * step(0.0, p.x) * step(p.x, 3.0));
    fragColor = vec4(col, 1.0);
}
```

- 每 T 秒一轮：`fract(iTime / T)`
- 这个 0 到 1 的数可以看成「这一轮走到了百分之几」，记作 t。拿它去 mix 两个位置，就是从起点走到终点；拿它乘半径，就是从小长到大

## 让跳回去的那一下不显眼

每轮结束时 fract 从 1 一下跳回 0，画面也会跟着跳一下。常用的办法是让东西在一轮结束时正好消失：亮度用 `1.0 - t`，波纹长到最大时已经淡没了，下一轮再从小开始，就看不出跳。下面四格是一轮里 t = 0.1、0.35、0.6、0.85 时的波纹（半径 0.8t，亮度 1 − t）：

```figure 320x90
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格：一轮里 t = 0.1、0.35、0.6、0.85 时的波纹
    float w = iResolution.x / 4.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(w, iResolution.y)) / min(w, iResolution.y);
    float px = 2.0 / min(w, iResolution.y);
    float t = 0.1 + 0.25 * i;
    float ring = smoothstep(px, -px, abs(length(p) - 0.8 * t) - 0.04);
    vec3 col = vec3(0.02, 0.05, 0.04) + vec3(0.3, 1.0, 0.5) * ring * (1.0 - t);
    // 格子之间的分隔线
    col = mix(col, vec3(0.3), step(local.x, 1.0));
    fragColor = vec4(col, 1.0);
}
```

## 错开：减一个数

`fract(iTime - 0.25)` 和 `fract(iTime)` 节奏一样，只是晚了四分之一轮：同一个样子要晚 0.25 秒才出现。每 T 秒一轮时，晚 k 轮就写 `fract(iTime / T - k)`。错开半轮时加减都一样，写 `fract(iTime + 0.5)` 也行。几个东西依次晚同样的一段，就是一个接一个：示例里的两圈波纹、加载动画里的几个点都是这样。

想让东西一闪一闪，可以把每一轮切成两半：`step(0.5, fract(iTime * 2.0))` 每秒亮灭两次，输入框里的光标就是这么闪的。

## 这一节的练习

三道填空依次是：让一个点每 2 秒从左走到右、让一圈波纹扩大并变淡、再加一圈错开半轮的波纹。挑战是加载中的三个点，轮流亮起再暗下去。
