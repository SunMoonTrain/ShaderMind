先看「示例」：一个罩子一样的护盾，看得到背后那一面。单击 `2.0` 拖一拖，改轮廓上那圈光有多宽。

第 7 级做过平面的护盾，这一节做能绕着看的。用到的全是学过的：边缘光、噪声，加上透明度。

## 透明度直接写

画模型时，`fragColor` 的第四个分量就是**不透明度**：1 是实的，0 完全看不见，中间的和后面的东西混在一起。护盾的不透明度跟着边缘光走，中间淡，轮廓实：

```glsl
float a = 0.08 + 0.8 * rim;
```

## 背面也看得见

半透明的球，正面和背面叠在一起都看得到，程序先画背面再画正面。背面的法线背对着你，直接算边缘光，点积是负的，被 max 截成 0，整个背面就全亮了。所以先翻过来：

```glsl
vec3 n = gl_FrontFacing ? normal : -normal;
```

背面再淡一点，前后就分得开。下图左边没翻，右边翻了：

```figure 340x170
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 2 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    vec3 bg = vec3(0.09, 0.10, 0.12);
    vec3 tint = vec3(0.35, 0.75, 1.0);
    float front = pow(1.0 - max(dot(n, v), 0.0), 2.0);
    // 背面：没翻的点积是负的，截成 0，边缘光全是 1
    float back = k < 0.5 ? 1.0 : front;
    col = mix(bg, tint, (0.08 + 0.8 * back) * 0.5);
    col = mix(col, tint, 0.08 + 0.8 * front);
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 波纹贴着球面荡开

第 7 级的波纹是平面上的圆环。现在打中的地方 `hit` 是球面上的一个点，到它的距离直接用三维的 `length`：

```glsl
float dist = length(pos - hit);
float ring = smoothstep(0.05, 0.0, abs(dist - since * 0.6));
```

`since` 是挨打以后过了多久，环的半径跟着它变大，转到哪边看，环都贴着球面。球面上的一个点，拿一个方向 normalize 再乘半径 0.5 就是。

## 这一节的练习

三道填空依次是：轮廓实、中间透，翻过背面的法线，荡开的波纹。挑战是一个完整的护盾，每 2 秒挨一下。
