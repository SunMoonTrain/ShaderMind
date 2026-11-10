先看「示例」：画面中间一个干净的圆，边缘没有锯齿。单击代码里的 `0.5` 拖一拖，圆就跟着变大变小。

第 1 级里每个像素问的是「我在哪」。画形状要多问一句：「我离边界有多远」。这一个数就决定了像素在形状里面、外面，还是正好在边上。

## 先换一套坐标：居中、按短边归一化

画形状时希望画面中心是原点，而且圆不会被拉成椭圆。把像素坐标减去画布尺寸的一半，再除以短边的一半：

$$
p = \frac{2\,\text{fragCoord} - \text{iResolution}_{xy}}{\min(\text{iResolution}_x,\ \text{iResolution}_y)}
$$

代码写成 `vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);`。在编辑器里打 `uv` 补全出来的就是这个式子，只是变量名叫 uv。这样画面中心是 (0, 0)，短边方向从 −1 到 1，x 和 y 一样长。

## 有向距离场

点 p 到圆心的距离是 `length(p)`。减去半径 r，就是 p 到**圆边**的距离，而且带符号：

$$
d = \lVert p \rVert - r
$$

- d < 0：在圆里面
- d = 0：正好在边上
- d > 0：在圆外面，数值就是离边多远

这种「每个点离形状的边界有多远、里面算负数」的场，叫有向距离场（SDF，signed distance field）。下图把一个半径 0.5 的圆的距离场画成颜色：外面橙、里面蓝，离边越远越亮，每隔 0.1 一道等高线，白线是 d = 0 的边：

```figure 320x200
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.5);
    vec3 col = d > 0.0 ? vec3(0.95, 0.6, 0.3) : vec3(0.4, 0.7, 1.0);
    col *= 1.0 - exp(-4.0 * abs(d));
    col *= 0.85 + 0.15 * cos(62.8318 * d);
    col = mix(col, vec3(1.0), smoothstep(1.5 * px, 0.0, abs(d)));
    fragColor = vec4(col, 1.0);
}
```

## 用距离画形状：边缘要柔一点

有了 d，「在不在圆里」就是 `step(d, 0.0)`。但一刀切的边会有锯齿，抗锯齿（AA，anti-aliasing）的做法是让边缘在一两个像素里过渡：先算出一个像素在 p 坐标里有多长，再用 smoothstep：

```glsl
float px = 2.0 / min(iResolution.x, iResolution.y);   // 一个像素有多长
float shape = smoothstep(px, -px, d);                  // 里面 1，外面 0，边上两个像素过渡
```

smoothstep 的两条边是反着写的（px 在前、−px 在后），所以 d 越小（越往里）值越大。

> 判定比的是像素，抗锯齿请照这个写法。`1.0 - smoothstep(0.0, px, d)` 这类写法看着差不多，边却往外挪了半个像素，会判不过；直接用 `step` 不抗锯齿，有的题也会差一点判不过。

上面算出的 shape 就是第 1 级说的「更有意思的 t」：以前 t 从 uv 算，现在从离边多远算。上色照旧用 mix，`mix(背景, 形状色, shape)`：圆里是形状色，圆外是背景，边上两个像素在两种颜色之间过渡。

## 挪圆心、合起来

- 圆心挪到 c：先把坐标挪过去，`length(p - c) - r`
- 两个形状合起来：每个点取**离哪个形状更近**，也就是 `min(d1, d2)`

从这一节起，圆的距离场写成函数 `sdCircle(p, r)`，放在课程的公共函数库里。用到它的题目会把它原样抄在文件开头的锁定区，直接调用就行。

## 这一节的练习

三道填空依次是：算出居中的坐标 p、挪了圆心的圆、用 min 把两个圆合起来。挑战是用 sdCircle 画两个圆拼成的形状，并给它上色。
