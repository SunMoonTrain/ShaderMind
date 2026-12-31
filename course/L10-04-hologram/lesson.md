先看「示例」：一个投在空中的方块，横着一条条扫描线，棱边发亮。单击 `90.0` 拖一拖，改扫描线的疏密。

全息投影没有新的原理，是几样小东西叠起来，每一样都很简单。这一节画在方块上，棱边看得更清楚。

## 扫描线

按高度画细横纹，再让它慢慢往上走。用 sin 比用 fract 柔和，更像光：

```glsl
float line = 0.5 + 0.5 * sin(pos.y * 90.0 - iTime * 5.0);
```

减去 `iTime`，图案往 y 大的方向走，也就是往上。按 `pos.y` 画，线就长在模型上，转动时跟着模型；要是按屏幕坐标画，转动时线会在表面上打滑。

## 发亮的棱边

方块每一面的 `uv` 都是 0 到 1，离这一面的边有多近，就看 uv 离 0 或 1 有多近。四条边里取最近的：

```glsl
vec2 toEdge = min(uv, 1.0 - uv);
float edge = smoothstep(0.03, 0.0, min(toEdge.x, toEdge.y));
```

`min(uv, 1.0 - uv)` 对两个分量各算一次：x 是离左右边的距离，y 是离上下边的距离。下图从左到右：离左右边的距离、离四边的距离、切出来的棱：

```figure 330x110
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着三格，每格是方块的一个面
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = (vec2(fragCoord.x - k * cw, fragCoord.y) - 6.0) / (vec2(cw, iResolution.y) - 12.0);
    vec2 toEdge = min(uv, 1.0 - uv);
    float near = min(toEdge.x, toEdge.y);
    vec3 col = vec3(toEdge.x * 2.0);
    if (k > 0.5) col = vec3(near * 2.0);
    if (k > 1.5) col = vec3(0.3, 0.9, 1.0) * (0.12 + smoothstep(0.05, 0.0, near));
    if (near < 0.0) col = vec3(0.09, 0.10, 0.12);
    fragColor = vec4(col, 1.0);
}
```

## 扫过去的亮带

一道亮带从下往上扫，扫完再来。先用 fract 算出它现在在哪个高度，再看这一点离它多远，越近越亮。`exp(-距离 × k)` 是第 2 级外发光的办法：

```glsl
float bandY = fract(iTime * 0.4) * 1.4 - 0.7;
float band = exp(-25.0 * abs(pos.y - bandY));
```

方块的高度是 −0.5 到 0.5，亮带走 −0.7 到 0.7，两头多出一截，进出就不突然。

## 这一节的练习

三道填空依次是：扫描线、棱边、扫过去的亮带。挑战把它们叠在一起，再加上闪烁。
