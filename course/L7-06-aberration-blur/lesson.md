先看「示例」：场景一下一下地「冲」：四周拉成一道道往外的模糊，边上还带着红蓝彩边，中间始终是清楚的。单击 `0.15` 拖一拖，改冲得多猛。

## 色差：三个颜色各在一处读

便宜的镜头会把红、绿、蓝弯得不一样多，画面边上出彩边。游戏里拿它表现受击、眩晕、冲刺。做法是三个颜色各读一次，读的地方沿着离开中心的方向错开一点：

```glsl
vec2 dir = uv - 0.5;                                    // 离开中心的方向，越往外越长
float r = texture(iChannel0, uv + dir * 0.03).r;        // 红往外一点读
float g = texture(iChannel0, uv).g;                     // 绿在原处
float b = texture(iChannel0, uv - dir * 0.03).b;        // 蓝往里一点读
```

中心 dir 是 0，三个颜色读同一处，不出彩边；越往外错得越开。

## 径向模糊：往中心取几个点平均

冲得很快时，四周的东西被拉成一道道指向中心的线。做法是从这一点往中心取 8 个点，平均起来：

```glsl
vec3 col = vec3(0.0);
for (int i = 0; i < 8; i++) {
    vec2 st = uv - dir * 0.15 * float(i) / 8.0;   // 第 i 个点：往中心挪了 i/8 的 15%
    col += texture(iChannel0, st).rgb;
}
col /= 8.0;
```

for 循环在第 5 级的分形噪声里用过；`float(i)` 把整数换成小数才能拿去乘。中心 dir 是 0，8 个点都在原处，不糊；越往外，8 个点拉得越开，糊得越厉害。

下面三格从左到右：原样、色差（错得比练习里大，看得清）、径向模糊：

```figure 300x100
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：原样、色差、径向模糊
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec2 dir = uv - 0.5;
    vec3 col = texture(iChannel0, uv).rgb;
    if (k > 0.5 && k < 1.5) {
        col = vec3(texture(iChannel0, uv + dir * 0.06).r, texture(iChannel0, uv).g, texture(iChannel0, uv - dir * 0.06).b);
    }
    if (k > 1.5) {
        col = vec3(0.0);
        for (int i = 0; i < 8; i++) {
            col += texture(iChannel0, uv - dir * 0.2 * float(i) / 8.0).rgb;
        }
        col /= 8.0;
    }
    fragColor = vec4(col, 1.0);
}
```

## 一下一下地冲

把模糊的强度换成随时间变的数，就是一下一下的冲刺：`strength = 0.1 + 0.1 * sin(iTime * 2.0)`，在 0 到 0.2 之间来回。

## 这一节的练习

三道填空依次是：色差、径向模糊、让强度随时间变。挑战是冲刺：径向模糊的红、绿、蓝各拉得不一样长，模糊和彩边一起出来。
