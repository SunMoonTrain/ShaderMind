先看「示例」：一片起伏的水面，波峰波谷有明有暗，还闪着高光。把 `normal = ` 那一行前面加上 `//` 注释掉，明暗马上消失，只剩轮廓在动。

上一节留了个问题：推出来的鼓包没有明暗。原因是 `mainVertex` 只改了 `pos`，`normal` 还是原来的，光照不知道形状变了。

这一节画在平面上，它正对着 −z，最简单。

## 坡度：往旁边挪一小步

高度写成一个函数 `height(p)`，p 是平面上的位置。想知道这里往右是上坡还是下坡，就往右挪一小步 e，看高度变了多少，再除以步长：

$$
d_x = \frac{h(x + e,\ y) - h(x,\ y)}{e}
$$

这叫**差分**。结果是正数就是上坡，负数是下坡，0 是平的，绝对值越大越陡。往上再挪一步，得到 `dy`。

## 法线往下坡倒

平地的法线直直朝外。有了坡，法线就往下坡的方向倒。往右是上坡，法线就往左倒，所以是减：

```glsl
normal = normalize(normal - vec3(1.0, 0.0, 0.0) * dx - vec3(0.0, 1.0, 0.0) * dy);
```

`vec3(1, 0, 0)` 是平面上往右的方向，`vec3(0, 1, 0)` 是往上的方向。下图是水面的侧面，蓝线是高度，橙色的短线是各处的法线：

```figure 340x130
float height(float x) {
    return 0.22 * sin(x * 4.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横轴从 -1.7 到 1.7，和纵轴一样大小
    float px = 1.3 / iResolution.y;
    vec2 p = (fragCoord - iResolution.xy * vec2(0.5, 0.35)) * px;
    vec3 col = vec3(0.09, 0.10, 0.12);
    float slope = 0.88 * cos(p.x * 4.0);
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(2.5 * px, 0.5 * px, abs(p.y - height(p.x)) / sqrt(1.0 + slope * slope)));
    // 每隔 0.28 一根法线，长 0.3
    float best = 1.0;
    for (int i = -6; i <= 6; i++) {
        float x = float(i) * 0.28;
        vec2 a = vec2(x, height(x));
        vec2 n = normalize(vec2(-0.88 * cos(x * 4.0), 1.0));
        float along = clamp(dot(p - a, n), 0.0, 0.3);
        best = min(best, length(p - a - n * along));
    }
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(2.0 * px, 0.5 * px, best));
    fragColor = vec4(col, 1.0);
}
```

步子 e 取 0.01 左右：太大，细小的起伏就跨过去了；太小，两次的高度差得太少，算不准。

## 先算好，再挪

坡度要用原来的位置算，所以先把要用的高度都算出来，最后再改 `pos`。

## 这一节的练习

三道填空依次是：横向的坡度、竖向的坡度、把法线倒过去。挑战是从零写一片水面。
