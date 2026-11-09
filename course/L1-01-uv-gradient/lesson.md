先打开右边的「示例」看一眼：画面左下角是暗的，往右越来越红，往上越来越绿，右上角发黄。这张图只用了一行有意思的代码：把每个像素的位置直接当成颜色。

## 每个像素只问一件事

片段着色器（fragment shader）是一段对**每个像素各跑一遍**的小程序。它不知道旁边的像素在干什么，只回答一个问题：「我在哪，该是什么颜色」。

在 ShaderMind 里，这段程序写成 `mainImage`：

- `fragCoord` 是这个像素的位置，单位是像素，左下角是原点；像素的中心落在 .5 上，最左下那个像素是 (0.5, 0.5)
- `iResolution` 是画布的尺寸，`iResolution.xy` 就是宽和高（像素）
- `fragColor` 是要填的颜色，四个分量是红、绿、蓝和不透明度（alpha），每个都在 0 到 1 之间

## 把位置变成 0 到 1：uv

像素坐标跟着画布大小变，不好用。除以画布尺寸，就得到不管画布多大都是 0 到 1 的坐标，习惯上叫 uv（纹理坐标，texture coordinates）：

$$
uv = \frac{\text{fragCoord}}{\text{iResolution}_{xy}}
$$

`uv.x` 从左到右是 0 到 1，`uv.y` 从下到上是 0 到 1。下面这张图把 uv 画成颜色（红是 uv.x、绿是 uv.y），白线画在 0.25、0.5、0.75 的位置：

```figure 320x200
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 col = vec3(uv, 0.0);
    // 每隔 0.25 画一条细线
    vec2 g = abs(fract(uv * 4.0 + 0.5) - 0.5) / fwidth(uv * 4.0);
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    col = mix(col, vec3(1.0), line * 0.7);
    fragColor = vec4(col, 1.0);
}
```

## 颜色就是三个 0 到 1 的数

颜色写成 `vec3(红, 绿, 蓝)`，这种写法叫 RGB（red、green、blue），三个分量都在 0 到 1 之间：`vec3(0.0)` 是黑，`vec3(1.0)` 是白，`vec3(1.0, 0.0, 0.0)` 是纯红。三个分量一样时是灰色，所以 `vec3(uv.x)` 就是一条从左到右、从黑到白的渐变：

```figure 320x60
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    fragColor = vec4(vec3(uv.x), 1.0);
}
```

渐变往哪个方向、从哪头亮，全看你怎么从 uv 算出这个数：

- `uv.x`：从左到右变亮
- `1.0 - uv.x`：反过来，从左到右变暗
- `uv.y`：从下到上变亮
- `(uv.x + uv.y) * 0.5`：沿对角线变亮，左下最暗、右上最亮

> 拧一拧：在示例里单击 `0.25`，拖动弹出来的滑条，看蓝色分量怎么影响整张图；再把 `uv.y` 改成 `1.0 - uv.y`，绿色就从上往下了。

## 这一节的练习

三道填空依次是：算出 uv、反过来的黑白渐变、沿对角线的渐变。挑战是一张从深蓝过渡到浅蓝的天空，用这一节的东西就能写出来。
