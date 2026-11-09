先看「示例」：画面从左边的暖橙色均匀过渡到右边的冷蓝色。单击 `vec3(...)` 前面的小色块，可以直接取色，画面跟着变。

前两节算出的都是「一个 0 到 1 的数」：uv 的某个分量、step 或 smoothstep 的结果。这一节用这个数去选颜色。

## mix：在两种颜色之间取一点

`mix(a, b, t)` 按 t 在 a 和 b 之间取一点：t = 0 时是 a，t = 1 时是 b，t = 0.5 时正好一半一半：

$$
\text{mix}(a, b, t) = a\,(1 - t) + b\,t
$$

a、b 是颜色（vec3）时，红、绿、蓝三个分量各自按同一个 t 混合。第一节挑战里写的 `bottom + (top - bottom) * uv.y`，展开就是这个式子，只是换了个写法。

## t 从哪来，决定颜色怎么分布

同样两种颜色，t 一换，过渡的样子就完全不同。下图从上到下三条，t 分别是 `uv.x`、`smoothstep(0.45, 0.55, uv.x)`、`step(0.5, uv.x)`：

```figure 320x210
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 warm = vec3(0.95, 0.45, 0.20);
    vec3 cool = vec3(0.20, 0.45, 0.95);
    float t = uv.x;                                        // 上：整片渐变
    if (uv.y < 2.0 / 3.0) t = smoothstep(0.45, 0.55, uv.x); // 中：柔和分界
    if (uv.y < 1.0 / 3.0) t = step(0.5, uv.x);             // 下：硬边
    vec3 col = mix(warm, cool, t);
    // 三条之间留一道黑缝
    float gap = min(abs(uv.y - 1.0 / 3.0), abs(uv.y - 2.0 / 3.0));
    col *= smoothstep(0.0, 3.0 / iResolution.y, gap);
    fragColor = vec4(col, 1.0);
}
```

- `t = uv.x`：整片渐变，每个位置的颜色都不一样
- `t = smoothstep(0.45, 0.55, uv.x)`：左右两块纯色，中间一条 0.1 宽的柔和分界
- `t = step(0.5, uv.x)`：两块纯色，硬边

> 记住这个套路：先算出一个 0 到 1 的 t，再用 `mix` 选颜色。后面画形状、做动画、加噪声，都是在想办法算出更有意思的 t。

## 三种颜色：分两段混

mix 一次只混两种颜色。要从下到上经过三种颜色，就分两段：

1. 下半段：`t1 = clamp(uv.y * 2.0, 0.0, 1.0)`，uv.y 从 0 到 0.5 时 t1 从 0 升到 1，之后一直是 1；用它在第一、第二种颜色之间混
2. 上半段：`t2 = clamp(uv.y * 2.0 - 1.0, 0.0, 1.0)`，uv.y 到 0.5 之前一直是 0，之后从 0 升到 1；用它在上一步的结果和第三种颜色之间再混一次

`clamp(x, 0.0, 1.0)` 把 x 夹在 0 到 1 之间，超出的部分就停在 0 或 1 上。

## 这一节的练习

三道填空依次是：横向的两色渐变、竖向的两色渐变、用 smoothstep 做柔和的两色分界。挑战是一张三种颜色的日落天空。
