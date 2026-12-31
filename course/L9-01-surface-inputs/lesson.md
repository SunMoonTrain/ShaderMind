先看「示例」：一个可以转动的球，颜色就是表面的朝向，上面有一条条横纹。左键拖着转一转，单击 `8.0` 拖一拖，改横纹的疏密。

从这一级起，画的不再是一张平面，而是一个模型的表面。预览和目标都能转，两边一起动。

## 换了一个入口

前面八级写的是 `mainImage`，问的是「我在画布的哪里」。模型的表面写 `mainSurface`，问的是「我在表面的哪里」：

```glsl
void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)
```

- `pos`：这一点的**位置**。球心是原点，球的半径是 0.5，所以三个分量都在 −0.5 到 0.5 之间
- `normal`：**法线**，表面在这里朝哪个方向，长度是 1，三个分量在 −1 到 1 之间
- `uv`：贴图坐标，从 0 到 1，和前面的 uv 一样；横着绕球一圈，竖着从底到顶

方向和 Unity 一样：x 向右，y 向上，z 朝里，所以正对着你的那一面是 −z。转动的是你的眼睛，模型不动：按 `pos` 画的图案就像长在表面上。

## 有负数，先挪到 0 到 1

颜色只有 0 到 1，位置和法线有负数，直接当颜色，小于 0 的部分全是黑的。

- 位置是 −0.5 到 0.5：加 0.5
- 法线是 −1 到 1：先乘 0.5 再加 0.5

下图左边是法线直接当颜色，右边是换算过的。右边那种蓝绿紫的颜色你在法线贴图里见过，就是它：

```figure 320x160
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
    col = k < 0.5 ? n : n * 0.5 + 0.5;
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

读颜色就能读出方向：越红越朝右，越绿越朝上，正对着你的地方蓝色最少，因为 z 是 −1。

## 按位置画图案

有了 `pos`，前面学的都能用上。`fract(pos.y * 8.0)` 沿着高度每隔 1/8 重复一次，就是一圈圈横纹。哪里朝上，看 `normal.y`：1 是正上方，0 是侧面，−1 是正下方。

## 这一节的练习

三道填空依次是：位置当颜色、法线当颜色、按 uv 画格子。挑战是按朝向给球上色，做一座雪山。
