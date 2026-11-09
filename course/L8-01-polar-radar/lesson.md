先看「示例」：一个雷达屏，深绿的圆盘上一圈圈距离环，一条亮线逆时针扫过去，后面拖着慢慢变暗的尾巴；圆盘外面是透明的，可以叠在界面上。单击 `2.0` 拖一拖，改转一圈要几秒。

## 极坐标：多远、哪个方向

到现在为止，一个点都用 x、y 说：往右多少、往上多少。换个说法也行：**离中心多远**、**在哪个方向**。这叫极坐标：

```glsl
float r = length(p);                              // 离中心多远
float a = fract(atan(p.y, p.x) / 6.28318);        // 在哪个方向，0 到 1
```

`atan(p.y, p.x)`（两个参数，先 y 后 x）算出方向的角度，单位是弧度，从 −π 到 π。除以 2π（6.28318）变成 −0.5 到 0.5，再取 fract 变成 0 到 1：正右是 0，正上是 0.25，正左是 0.5，正下是 0.75，逆时针转一圈回到 1。

下面三格从左到右：r、a、按 a 分成 8 份：

```figure 300x100
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：到中心的距离 r、角度 a、按角度分成 8 份
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 local = vec2(fragCoord.x - k * cw, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    float r = length(p);
    float a = fract(atan(p.y, p.x) / 6.28318);
    vec3 col = vec3(r);
    if (k > 0.5) col = vec3(a);
    if (k > 1.5) col = 0.5 + 0.5 * cos(6.28318 * (floor(a * 8.0) / 8.0 + vec3(0.0, 0.33, 0.67)));
    fragColor = vec4(col, 1.0);
}
```

第二格正右那条线上，a 从 1 突然跳回 0，这是一圈的起点。

## 扫描的尾巴

扫描线每 2 秒逆时针转一圈，现在在 `beam = fract(iTime / 2.0)` 的方向。一个点被扫过去多久，是 `behind = fract(beam - a)`：刚扫过是 0，越往后越大，快转完一圈时接近 1。尾巴是 `exp(-6.0 * behind)`：刚扫过的地方最亮，后面慢慢暗下去；扫描线前面就是 behind 接近 1 的地方，几乎是黑的，所以扫描线有一条清楚的前沿。

下面左格是 behind，右格是尾巴，扫描线停在正上方：

```figure 240x120
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左格是 behind（被扫过去多久），右格是尾巴 exp(-6 × behind)；扫描线停在正上方（beam = 0.25）
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 local = vec2(fragCoord.x - k * cw, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    float a = fract(atan(p.y, p.x) / 6.28318);
    float behind = fract(0.25 - a);
    float v = behind;
    if (k > 0.5) v = exp(-6.0 * behind);
    float disc = smoothstep(0.92, 0.9, length(p));
    fragColor = vec4(vec3(v) * disc, 1.0);
}
```

## 距离环

每隔 0.3 画一圈细线，和第 3 级的条纹一个道理，只是按 r 算：`r / 0.3` 每过一圈加 1，`abs(fract(r / 0.3 + 0.5) - 0.5)` 是离最近的整数多远，乘回 0.3 就是离最近一圈多远。离得不到一个像素的地方画成线：`smoothstep(px, 0.0, 这个距离)`。

## 这一节的练习

三道填空依次是：算出角度、扫描的尾巴、距离环。挑战是完整的雷达：扫描线扫过两个目标时，目标亮一下再慢慢暗下去。
