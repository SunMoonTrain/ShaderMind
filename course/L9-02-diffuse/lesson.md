先看「示例」：一个被照亮的球。右键拖一拖，光就跟着动。单击 `0.2` 拖一拖，改暗面有多暗。

上一节的球颜色再花也是平的，缺的是明暗。这一节给它打上光。

## 越正对着光越亮

同样一束光，正着照，落在一小块上，很亮；斜着照，摊开在一大块上，就暗。斜到和表面平行，就照不到了。

两个方向有多一致，用点积算。`iLightDir` 是**指向光源**的方向，长度是 1；`normal` 长度也是 1，所以：

$$
\text{diff} = \max(\vec n \cdot \vec l,\ 0)
$$

正对着光是 1，垂直是 0，背对着是负数。背光的地方照不到，不该是负的，所以用 max 截到 0。这就是**漫反射**，石膏、纸、布都是这样亮的。

## 暗面不是死黑

真实的暗面也看得见东西，因为四周的墙和天空也会反射光。最省事的做法是加一点固定的亮度，叫**环境光**：

```glsl
float light = 0.2 + 0.8 * diff;
```

暗面是 0.2，最亮是 1。

## 想要柔和：半兰伯特

max 在明暗交界的地方一刀切下去，背光的半边全一样暗。把点积从 −1 到 1 挪到 0 到 1，再平方，暗面也有了层次，过渡也软了：

$$
\text{half} = (0.5\,\vec n \cdot \vec l + 0.5)^2
$$

它不符合真实的物理，但好看，很多游戏都用它。下图横轴是点积（−1 到 1），橙线是漫反射，蓝线是半兰伯特：

```figure 320x150
// 到曲线的像素距离：竖直距离按斜率换算
float curve(vec2 p, vec2 px, float y, float dy) {
    return smoothstep(2.5, 0.5, abs(p.y - y) / px.y / sqrt(1.0 + pow(dy / px.y, 2.0)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横轴点积从 -1.15 到 1.15，纵轴亮度从 -0.1 到 1.1
    vec2 px = vec2(2.30, 1.20) / iResolution.xy;
    vec2 p = vec2(-1.15, -0.10) + fragCoord * px;
    float x = p.x;
    vec3 col = vec3(0.09, 0.10, 0.12);
    col = mix(col, vec3(0.3), smoothstep(1.5, 0.5, min(abs(p.x) / px.x, min(abs(p.y), abs(p.y - 1.0)) / px.y)));
    col = mix(col, vec3(1.0, 0.6, 0.2), curve(p, px, max(x, 0.0), (max((x + px.x), 0.0)) - (max(x, 0.0))));
    col = mix(col, vec3(0.3, 0.75, 1.0), curve(p, px, (0.5 * x + 0.5) * (0.5 * x + 0.5), ((0.5 * (x + px.x) + 0.5) * (0.5 * (x + px.x) + 0.5)) - ((0.5 * x + 0.5) * (0.5 * x + 0.5))));
    fragColor = vec4(col, 1.0);
}
```

下图从左到右：只有漫反射、加上环境光、半兰伯特：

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
    if (k > 0.5) light = 0.2 + 0.8 * max(d, 0.0);
    if (k > 1.5) light = pow(0.5 * d + 0.5, 2.0);
    col = vec3(0.9, 0.85, 0.78) * light;
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 这一节的练习

三道填空依次是：漫反射、加环境光、换成半兰伯特。挑战是一个石膏球，环境光也分上下：天空偏蓝，地面偏暖。
