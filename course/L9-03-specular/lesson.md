先看「示例」：一个塑料球，右上方有一块亮斑。左键转一转，亮斑会在表面上滑动。单击 `60.0` 拖一拖，改表面有多光滑。

漫反射从哪边看都一样亮。塑料、金属、水不一样，它们有一块跟着你的眼睛走的亮斑，叫**高光**，其实是光源的倒影。

## 视线方向

要跟着眼睛走，先要知道眼睛在哪。`iCameraPos` 是相机的位置，和 `pos` 在同一个坐标系里。从表面指向眼睛的方向：

```glsl
vec3 view = normalize(iCameraPos - pos);
```

`normalize` 把长度变成 1，只留方向。

## 半程向量

镜面反射的规则是入射角等于反射角。也就是说，光能刚好弹进眼睛的地方，法线正好在光的方向和视线方向的**正中间**。正中间的方向，把两个方向加起来再 normalize 就是：

```glsl
vec3 halfway = normalize(iLightDir + view);
```

法线和它越贴近，越能看到光源的倒影。贴近的程度还是用点积。

## 次方收成亮斑

点积从亮到暗变得很慢，直接用是一大片光。取很高的次方，只有非常接近 1 的地方才留得下来：

$$
\text{spec} = \max(\vec n \cdot \vec h,\ 0)^{s}
$$

s 越大，亮斑越小越锐，表面看着越光滑；s 越小，亮斑摊得越开，越粗糙。下图 s 从左到右是 5、30、200：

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
    vec3 h = normalize(l + v);
    float s = k < 0.5 ? 5.0 : (k < 1.5 ? 30.0 : 200.0);
    float spec = pow(max(dot(n, h), 0.0), s);
    col = vec3(0.12, 0.3, 0.6) * (0.2 + 0.8 * max(dot(n, l), 0.0)) + spec * 0.8;
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

高光是倒影，颜色是光的颜色，不乘物体的颜色，直接**加**在漫反射上。

## 这一节的练习

三道填空依次是：视线方向、高光、一半光滑一半粗糙。挑战是一个红黑相间的球：红的是亮漆，黑的是橡胶。
