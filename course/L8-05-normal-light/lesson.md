先看「示例」：一面砖墙，一盏灯绕着画面中心转，砖的边一侧亮、一侧暗，像真的凸出来一样；离灯远的地方暗下去。可这只是一张平平的图。单击 `0.3` 拖一拖，改灯离墙多高。

## 法线：表面朝哪

**法线**是表面朝哪个方向，一个长度为 1 的箭头。平的墙面法线都朝外，正对着我们：(0, 0, 1)。砖的上沿往上歪，法线偏向 +y；右沿往右歪，偏向 +x。

**法线贴图**把每个像素的法线存成颜色：方向的三个分量是 −1 到 1，加 1 再除以 2 变成 0 到 1，存进 RGB。朝外的 (0, 0, 1) 存成 (0.5, 0.5, 1)，一种淡蓝紫色，所以法线贴图看起来大多是这个颜色。读回来反过来做：

```glsl
vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
```

这一节 iChannel0 是砖墙的颜色，iChannel1 是配套的法线贴图。

## 亮度：朝着灯就亮

一个面正对着光最亮，侧着暗一些，背对着光就是黑的。用点积算：`max(dot(n, l), 0.0)`，l 是从这一点指向灯的方向（长度 1）。两个方向一样时点积是 1，垂直是 0，背对是负的，max 把它压成 0。这叫漫反射。

颜色 = 墙的颜色 ×（一点环境光 + 漫反射）。环境光是到处都有的一点亮，不然背光的地方全黑。

下面三格从左到右：墙的颜色、法线贴图、光从左上方照过来：

```figure 300x100
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：颜色、法线贴图、打光（光从左上方来）
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec3 albedo = texture(iChannel0, uv).rgb;
    vec3 col = albedo;
    if (k > 0.5) col = texture(iChannel1, uv).rgb;
    if (k > 1.5) {
        vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
        float diff = max(dot(n, normalize(vec3(-0.5, 0.5, 0.7))), 0.0);
        col = albedo * (0.25 + 0.75 * diff);
    }
    fragColor = vec4(col, 1.0);
}
```

## 会动的灯，离远了就暗

灯是一个点，在 light 处，比墙面高 0.3：从这一点指向灯是 `normalize(vec3(light - uv, 0.3))`。灯绕着画面中心转，砖亮的那一侧就跟着转。

离灯越远越暗：`fall = 1.0 / (1.0 + 10.0 * 距离²)`，距离² 用 `dot(light - uv, light - uv)`，不用开方。灯底下是 1，往外慢慢变小。

到了 Unity 里，法线贴图这类存数据的图，导入时要把 sRGB 关掉，读出来才是原样的数。

## 这一节的练习

三道填空依次是：读出法线、会动的灯、离灯越远越暗。挑战是一支火把：暖色的光绕着墙走，一闪一闪，没照到的地方是暗蓝色。
