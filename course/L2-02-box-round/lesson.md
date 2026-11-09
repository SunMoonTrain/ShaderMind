先看「示例」：一个圆角矩形。单击 `0.12` 拖一拖，圆角跟着变大变小；拖到 0.3，它就成了两头圆的胶囊。单击 `vec2` 还能拖动改大小。

## 矩形的距离场

中心在原点、半宽和半高是 b 的矩形，距离场是公共函数库里的 `sdBox`：

```glsl
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
```

一步一步看：

1. `abs(p)`：矩形上下、左右都对称，先把点都折到右上角那一块，只算一个角就够了
2. `d = abs(p) - b`：d.x 是点在横向上超出矩形多少，d.y 是纵向上超出多少，负数表示没超出
3. 在矩形外面：超出的部分（没超出的当 0）组成一个小向量，它的长度就是到矩形的距离，`length(max(d, 0.0))`
4. 在矩形里面：d.x、d.y 都是负的，离得最近的那条边说了算，也就是两者里更接近 0 的那个，`min(max(d.x, d.y), 0.0)`

下图是半宽 0.6、半高 0.3 的矩形的距离场，画法和上一节一样。看外面的等高线：离矩形越远，角上就越圆。

```figure 320x200
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdBox(p, vec2(0.6, 0.3));
    vec3 col = d > 0.0 ? vec3(0.95, 0.6, 0.3) : vec3(0.4, 0.7, 1.0);
    col *= 1.0 - exp(-4.0 * abs(d));
    col *= 0.85 + 0.15 * cos(62.8318 * d);
    col = mix(col, vec3(1.0), smoothstep(1.5 * px, 0.0, abs(d)));
    fragColor = vec4(col, 1.0);
}
```

## 圆角：先缩小，再吹胖

距离场有个好用的性质：d − r 就是把形状往外扩 r。矩形外面的等高线在角上本来就是圆的，所以想要圆角半径 r 的矩形，就先把矩形缩小 r，再往外扩 r：

$$
d = \text{sdBox}(p,\ b - r) - r
$$

这样整体大小不变，四个角变成半径 r 的四分之一圆。r 等于短的那条半边时，就成了两头圆的胶囊。

## 挪到别处、叠在一起

- 中心挪到 c：和圆一样先挪坐标，`sdBox(p - c, b)`
- 几个形状各用各的颜色：一层一层用 mix 叠，后画的盖住先画的

```glsl
vec3 col = mix(bg, colorA, shapeA);   // 先画 A
col = mix(col, colorB, shapeB);       // B 盖在 A 上面
```

## 这一节的练习

三道填空依次是：用 sdBox 画矩形、加上圆角、把矩形挪到别处。挑战是一个带圆形图标的圆角按钮。
