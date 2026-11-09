先看「示例」：一个发光的球，背后是棋盘格：球外面是透明的，看得见格子。单击 `6.0` 拖一拖，光晕变宽变窄。

前五级 fragColor 的第四个数都写 1.0，程序也把它固定成 1。这一节保留透明度：课页照你写的 alpha 算，预览和目标都铺在棋盘格上，看得出哪里透明。

## alpha：这一点有多不透明

`fragColor = vec4(颜色, a)`：a 是 0 全透明，1 不透明，中间是半透明。放进游戏里，引擎按下面的式子把它叠到背后的画面上（Unity 里最常见的透明写法 `Blend SrcAlpha OneMinusSrcAlpha` 算的就是这个）：

$$
\text{结果} = \text{颜色} \cdot a + \text{背后} \cdot (1 - a)
$$

课页的棋盘格就是「背后」。这其实就是第 6 级第 1 节的 mix，只是遮罩换成了 alpha，背后那层由引擎提供。

## 颜色和 alpha 分开算

透明的特效，通常颜色和 alpha 各算各的：

- 颜色：常常就是一个固定的颜色，或者一条从暗到亮的色带
- alpha：用形状、衰减来算。实心圆是 `smoothstep(px, -px, d)`，光晕是第 2 级的 `exp(-k * max(d, 0.0))`，圆环是 `smoothstep(px, -px, abs(d) - w)`

颜色**不用**先乘 alpha，引擎（和课页）会替你乘。完全透明（a = 0）的地方，颜色写什么都看不见，判定也不管。下面三格是同一个颜色，alpha 分别是实心圆、光晕、圆环：

```figure 330x110
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格，颜色一样，alpha 不一样
    float w = iResolution.x / 3.0;
    float k = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - k * w, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(w, iResolution.y)) / min(w, iResolution.y);
    float px = 2.0 / min(w, iResolution.y);
    float d = sdCircle(p, 0.5);
    float a = smoothstep(px, -px, d);
    if (k > 0.5 && k < 1.5) a = exp(-6.0 * max(d, 0.0));
    if (k > 1.5) a = smoothstep(px, -px, abs(d) - 0.06);
    fragColor = vec4(0.3, 0.9, 1.0, a);
}
```

## 让它淡入淡出

alpha 再乘一个随时间变的数，整个特效就能淡入、淡出。比如第 3 级的 `1.0 - fract(iTime)`：每秒从不透明开始，慢慢淡没。

## 这一节的练习

三道填空依次是：实心圆的 alpha、光晕的 alpha、让光晕每 2 秒淡出一次。挑战是一个能叠在任何背景上、一闪一闪的光圈。
