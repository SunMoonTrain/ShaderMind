先看「示例」：同一张场景，叠上一层橙色的夕阳：整体染暖，亮的更亮、暗的更暗。单击 `0.6` 拖一拖，改夕阳的浓淡。

上一节的 mix 是「盖上去」。很多效果不是盖，而是两层颜色按某种规则**合**起来，这些规则叫叠加模式（blend mode）。Photoshop、Unity Shader Graph 的 Blend 节点里都有，公式都很短。下面 a 是底层的颜色，b 是上面那层，都在 0 到 1 之间：

- **加**（Add）：`a + b`。只会变亮，适合光、火花、发光；第 2 级的外发光就是加
- **乘**（Multiply）：`a * b`。只会变暗：乘白色不变，乘黑色变黑。适合阴影、染色、把白天变成夜晚
- **滤色**（Screen）：`1.0 - (1.0 - a) * (1.0 - b)`。把两边都反过来相乘，再反回去：只会变亮，但不会超过 1，比加柔和
- **叠加**（Overlay）：底层暗的地方按乘，亮的地方按滤色，结果是暗的更暗、亮的更亮，对比变强：

$$
\text{overlay}(a, b) = \begin{cases} 2ab & a < 0.5 \\ 1 - 2(1-a)(1-b) & a \ge 0.5 \end{cases}
$$

写成不分支的样子：`mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a))`。两个式子在 a = 0.5 时正好相等，接得上。

下面五格是场景和同一层橙色 `vec3(0.9, 0.5, 0.2)` 按不同的方式合：原图、加、乘、滤色、叠加：

```figure 320x80
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成五格
    float w = iResolution.x / 5.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = vec3(0.9, 0.5, 0.2);
    vec3 col = a;
    if (k > 0.5 && k < 1.5) col = a + b;
    if (k > 1.5 && k < 2.5) col = a * b;
    if (k > 2.5 && k < 3.5) col = 1.0 - (1.0 - a) * (1.0 - b);
    if (k > 3.5) col = mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a));
    // 格子之间的分隔线
    col = mix(col, vec3(0.1), step(local.x, 1.0) * step(0.5, k));
    fragColor = vec4(col, 1.0);
}
```

## 调强度

叠加模式算出来的是「全力」的结果。只想要一部分，就再和原来的颜色 mix 一下：`mix(a, 合出来的颜色, 强度)`。强度 0 是原图，1 是全力。

## 这一节的练习

三道填空依次是：用乘法把白天变成夜晚、用滤色加一团柔光、用叠加让画面更有对比。挑战是低血量时的警告：四周压暗，再一下下泛红。
