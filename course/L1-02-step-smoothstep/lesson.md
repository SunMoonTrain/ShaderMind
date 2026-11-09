先看「示例」：画面左边黑、右边白，中间有一段柔和的过渡。单击代码里的 `0.3` 或 `0.7` 拖一拖，过渡带就跟着移动、变宽、变窄。

上一节的渐变是「整片慢慢变」。这一节学的两个函数，把一个连续变化的数变成「在不在里面」：在里面是 1，不在是 0，边上要么一刀切、要么平滑过渡。

## step：一刀切

`step(edge, x)` 只回答「x 有没有过 edge」：

$$
\text{step}(e, x) = \begin{cases} 0 & x < e \\ 1 & x \ge e \end{cases}
$$

`step(0.5, uv.x)` 把画面从正中间切开，左边 0（黑）、右边 1（白）。注意参数的顺序：边界在前，要比的数在后。

## smoothstep：平滑地从 0 升到 1

一刀切的边是硬的，斜着切时还会出现锯齿。`smoothstep(e0, e1, x)` 在 e0 和 e1 之间平滑过渡：x 在 e0 以下是 0，在 e1 以上是 1，中间是一条两头平、中间陡的 S 形曲线：

$$
t = \text{clamp}\left(\frac{x - e_0}{e_1 - e_0},\ 0,\ 1\right),\qquad S = t^2\,(3 - 2t)
$$

下图横轴是 x，从 0 到 1；橙线是 `step(0.5, x)`，蓝线是 `smoothstep(0.3, 0.7, x)`，灰线标出 0.3、0.5、0.7：

```figure 320x200
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 四周留一点边：横轴 x 从 -0.1 到 1.1，纵轴从 -0.15 到 1.15
    vec2 p = vec2(uv.x * 1.2 - 0.1, uv.y * 1.3 - 0.15);
    vec3 col = vec3(0.09, 0.10, 0.12);
    float px = 1.3 / iResolution.y;
    // 0 和 1 两条横线，0.3、0.5、0.7 三条竖线
    float grid = min(min(abs(p.y), abs(p.y - 1.0)), min(min(abs(p.x - 0.3), abs(p.x - 0.5)), abs(p.x - 0.7)));
    col = mix(col, vec3(0.35), smoothstep(1.5 * px, 0.0, grid));
    float s1 = step(0.5, p.x);
    float s2 = smoothstep(0.3, 0.7, p.x);
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(3.0 * px, 0.0, abs(p.y - s2)));
    // step 画在上面、细一点，在 0.5 处补上竖着的一段：一刀跳上去
    float jump = length(vec2(p.x - 0.5, max(max(-p.y, p.y - 1.0), 0.0)));
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(1.5 * px, 0.0, min(abs(p.y - s1), jump)));
    fragColor = vec4(col, 1.0);
}
```

把 e0 和 e1 反过来写（e0 大于 e1），照上面的公式算，曲线就从 1 降到 0：x 越小，值越大。到第 2 级画形状时会天天见到：离边界的距离越小（越往里），值越大。GLSL 规范其实没规定 e0 大于 e1 时的结果，但常见的实现都照这个公式算，课程里统一这么写。

## 两个 smoothstep 相减：一条带子

`smoothstep(0.35, 0.40, x)` 在 0.40 以后都是 1，`smoothstep(0.60, 0.65, x)` 在 0.65 以后都是 1。前者减后者，就只剩 0.40 到 0.60 之间是 1，两边各有一段 0.05 宽的过渡：

```figure 320x120
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float band = smoothstep(0.35, 0.40, uv.x) - smoothstep(0.60, 0.65, uv.x);
    fragColor = vec4(vec3(band), 1.0);
}
```

> 判定比的是像素：过渡带的位置、宽度差一点，边上那一圈像素就对不上。题目注释里写了数的，照着写就行。

## 这一节的练习

三道填空依次是：用 step 从中间切开、用 smoothstep 做竖向的柔和过渡、两个 smoothstep 相减做一条竖带。挑战是一条横着的、有颜色的光带。
