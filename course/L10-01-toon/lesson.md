先看「示例」：一个像动画里画出来的球，明暗只有两块，高光是一个边缘清楚的白点。右键移动光，看分界线怎么走。单击 `0.1` 拖一拖，改亮面有多大。

前面学的光照都是慢慢过渡的。动画片里上色的人不会这么画，他们只涂两三块颜色。把过渡切掉，3D 模型就像画出来的，这叫**卡通渲染**，也叫赛璐璐。

## 切一刀

漫反射的点积从 −1 到 1 慢慢变。在某个地方切一刀，大于它的算亮面，小于它的算暗面：

```glsl
float lit = smoothstep(0.1, 0.12, dot(normal, iLightDir));
```

用 smoothstep 不用 step，是留一点点过渡，分界线上不起锯齿，这是第 1 级的办法。两个数离得越近，边越硬。

## 切成几段

想把亮的一面分成三段，先乘 3，取整，再除回去：

$$
\text{level} = \lceil \text{diff} \times 3 \rceil\ /\ 3
$$

ceil 是往上取整。diff 在 0 到 1/3 之间得 1/3，1/3 到 2/3 之间得 2/3，再往上得 1；背光的地方还是 0，另算一块，所以一共看到四块颜色。下图从左到右：没切、切成两块、亮面分三段：

```figure 330x110
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 3 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    float d = dot(n, l);
    float light = max(d, 0.0);
    if (k > 0.5) light = smoothstep(0.1, 0.12, d);
    if (k > 1.5) light = ceil(max(d, 0.0) * 3.0) / 3.0;
    col = mix(vec3(0.28, 0.22, 0.45), vec3(1.0, 0.72, 0.5), light);
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 暗面换颜色，不是变黑

上图的暗面是紫色，不是暗一点的橙色。亮面偏暖、暗面偏冷，画面才透气。所以不用乘法，用 mix 在两个颜色之间选。

## 高光和轮廓也要硬边

高光算出来以后，同样用很窄的 smoothstep 切一刀，剩下一个边缘清楚的白点。轮廓上勾一道深色的线，就是上一级的「离轮廓有多近」切一刀。

## 这一节的练习

三道填空依次是：明暗切成两块、亮面分三段、硬边的高光。挑战把它们合起来，再勾一道边。
