先看「示例」：场景像是在一台老电视上放：一行亮一行暗的细横线，四角暗下去，一条淡淡的亮带从上往下滚。单击 `0.7` 拖一拖，改四角暗得多厉害。

## 全屏后期读的是整个画面

前四节是贴在精灵上的。这一节和下一节是**全屏**的：游戏画面先画好，再整个过一遍着色器，叫后期。着色器读的是画好的整个画面，课里用 iChannel0 代替它（题目说明里写着「代替屏幕」）：

```glsl
vec3 col = texture(iChannel0, uv).rgb;   // 这一点原来是什么颜色
```

后期就是拿到原来的颜色再改：乘、加、换个地方读（第 4 级的扭曲）。到了 Unity 里，翻译会把 iChannel0 换成全屏效果拿到的那张画面。

## 扫描线：一行亮一行暗

老电视是一行一行扫出来的，行和行之间有暗缝。`fragCoord.y` 是第几行像素，像素中心落在 .5 上；乘 π 再取 sin，就是一行 1、一行 −1：

```glsl
float lines = 0.8 + 0.2 * sin(fragCoord.y * 3.14159);   // 一行 1.0，一行 0.6
col *= lines;
```

扫描线按屏幕像素算，所以不管画面多大，都是一行亮一行暗。

## 暗角：离中心越远越暗

第 6 级的低血量警告用过：`v = smoothstep(0.35, 0.75, length(uv - 0.5))`，中间是 0、四角是 1，颜色乘 `1.0 - 0.7 * v`。

## 亮带：一条滚动的横线

亮带的位置每 2 秒从上（1）滚到下（0）：`y = 1.0 - fract(iTime / 2.0)`；离它越近越亮，`band = smoothstep(0.08, 0.0, abs(uv.y - y))`，加到颜色上（光是加上去的）。

下面四格从左到右：原样、加扫描线、再加暗角、再加亮带：

```figure 320x80
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格：原样、加扫描线、加暗角、加亮带
    float cw = iResolution.x / 4.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec3 col = texture(iChannel0, uv).rgb;
    if (k > 0.5) col *= 0.8 + 0.2 * sin(fragCoord.y * 3.14159);
    if (k > 1.5) col *= 1.0 - 0.7 * smoothstep(0.35, 0.75, length(uv - 0.5));
    if (k > 2.5) col += 0.12 * smoothstep(0.08, 0.0, abs(uv.y - 0.6));
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

三道填空依次是：扫描线、暗角、滚动的亮带。挑战是一台老电视：画面在弯弯的显像管里，管外是黑的。
