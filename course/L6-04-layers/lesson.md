先看「示例」：一根能量条：深色的槽、按进度填满的渐变色、往右流的斜条纹、扫过的亮光、外面一圈描边。单击 `0.7` 拖一拖，改填了多少。

这一节没有新东西，只是把前面学过的几样按顺序叠起来。把能量条拆开，从下往上是：

1. 槽：深色的胶囊（第 2 级的圆角矩形）
2. 填充：横向的渐变色，只在进度以内。遮罩 = 胶囊的形状 × 进度线左边（第 6 级第 1 节的「相乘是都要」）
3. 条纹：往右流的斜条纹（第 3 级的 uv 滚动），用乘法把填充压暗一点
4. 流光：一条亮带扫过（第 3 级），加上去
5. 描边：胶囊的边上一圈亮线（第 2 级），最后盖上去

下面五行从上到下，是一层一层叠上去的样子：

```figure 320x200 t=0.6
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 五行，从上到下依次多叠一层
    float h = iResolution.y / 5.0;
    float row = floor(fragCoord.y / h);
    float layers = 5.0 - row;
    vec2 local = vec2(fragCoord.x, fragCoord.y - row * h);
    float halfW = iResolution.x / 2.0;
    vec2 p = (local - vec2(halfW, h / 2.0)) / halfW * 1.15;
    float px = 1.15 / halfW;
    float d = sdBox(p, vec2(0.8, 0.12) - 0.12) - 0.12;
    float shape = smoothstep(px, -px, d);
    float edge = mix(-0.8, 0.8, 0.7);
    float fillMask = shape * smoothstep(edge + px, edge - px, p.x);
    vec3 fillColor = mix(vec3(0.10, 0.60, 1.00), vec3(0.40, 1.00, 0.60), (p.x + 0.8) / 1.6);
    float stripes = 0.5 + 0.5 * sin((p.x + p.y - iTime * 0.3) * 40.0);
    float band = smoothstep(0.1, 0.0, abs(p.x - 0.3 * p.y - (fract(iTime / 2.0) * 2.4 - 1.2)));
    float line = smoothstep(px, -px, abs(d) - 0.012);
    vec3 col = vec3(0.06, 0.07, 0.10);
    col = mix(col, vec3(0.12, 0.13, 0.18), shape);
    if (layers > 1.5) col = mix(col, fillColor, fillMask);
    if (layers > 2.5) col *= 1.0 - 0.15 * stripes * fillMask;
    if (layers > 3.5) col += vec3(0.5) * band * fillMask;
    if (layers > 4.5) col = mix(col, vec3(0.75, 0.80, 0.95), line);
    fragColor = vec4(col, 1.0);
}
```

## 叠的规矩

- 从最底下一层开始：`vec3 col = 底色;`
- 盖上去的层算出自己的颜色和遮罩：`col = mix(col, 这层的颜色, 这层的遮罩);`
- 压暗的层用乘：`col *= 1.0 - 压暗的量 * 遮罩;`
- 发光的层加上去：`col += 光的颜色 * 光的强度 * 遮罩;`
- 顺序不同，结果就不同：要露在最上面的最后画。描边先画，就会被后面的填充盖掉一半；流光先画，就会被填充整个盖住

## 这一节的练习

两道填空依次是：算出填充那一层的遮罩、把各层按正确的顺序排好。挑战是游戏里「被选中的卡片」：卡面、扫过的流光、一闪一闪的外发光、金色的描边。
