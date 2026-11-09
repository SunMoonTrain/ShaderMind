先看「示例」：场景在一个圆里拧成漩涡，一直在转，门边一圈紫光，门外是透明的：这是一个传送门。单击 `2.5` 拖一拖，改漩涡拧得多厉害。

## 转一个角度

把点 p 绕原点逆时针转 a 弧度：

$$
x' = \cos a \cdot x - \sin a \cdot y,\qquad y' = \sin a \cdot x + \cos a \cdot y
$$

写成函数（第 1 道填空就是写它，之后它进了公共函数库，叫 `rotate`）：

```glsl
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
```

拿转过的坐标去读图，`texture(iChannel0, rotate(p, a) * 0.5 + 0.5)`：每个像素都去转过 a 的地方取色，看起来整张图往**反方向**（顺时针）转了 a。这和第 4 级说的「取色点和图走的方向相反」是一回事。`* 0.5 + 0.5` 把 −1 到 1 的 p 换成 0 到 1 的 uv。

## 漩涡：越靠中心转得越多

让转的角度跟着到中心的距离 r 变，`rotate(p, 2.5 * (1.0 - r))`：中心转 2.5，越往外转得越少，到 r = 1 就不转了。整张图就拧成了漩涡。角度再加上 iTime，漩涡就一直转。

下面三格从左到右：原样、整张转 0.5、拧成漩涡：

```figure 300x100
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：原样、整张转 0.5、越靠中心转得越多
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 local = vec2(fragCoord.x - k * cw, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    vec2 q = p;
    if (k > 0.5) q = rotate(p, 0.5);
    if (k > 1.5) q = rotate(p, 2.5 * (1.0 - length(p)));
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
```

## 门的边

漩涡只留在一个圆里：门是半径 0.7 的圆，`inside = smoothstep(px, -px, r - 0.7)`（第 2 级的圆）。门边一圈光，离门边越近越亮：`glow = exp(-20.0 * abs(r - 0.7))`。颜色往紫色按 glow 混，透明度取 inside 和 glow 里大的：门里看得见漩涡，门边是光，门外透明。

## 这一节的练习

三道填空依次是：写出旋转、拧成漩涡、门的边。挑战是传送门打开：门从中间一点张开，越往中心越暗，像一个深洞。
