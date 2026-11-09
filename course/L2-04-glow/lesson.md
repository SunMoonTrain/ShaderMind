先看「示例」：一个发光的圆环，像霓虹灯管。单击 `8.0` 拖一拖，光晕跟着变宽、变窄。

## 光晕：离得越远越暗

前面用距离画的都是「在不在里面」，边上一两个像素就过渡完了。发光要的是另一种用法：**离边越远越暗，慢慢暗下去**。最常用的是指数衰减：

$$
\text{glow} = e^{-k \cdot \max(d,\ 0)}
$$

- 在形状里面（d ≤ 0）：`max(d, 0.0)` 是 0，glow 是 1，最亮
- 在外面：离边越远 glow 越接近 0；k 越大暗得越快，光晕越窄

下图横轴是离边的距离 d（0 到 1），纵轴是 glow；橙线、蓝线、紫线的 k 分别是 3、8、20：

```figure 320x180
// 曲线 exp(-k·d)：返回这个像素离曲线够不够近
float curve(vec2 p, vec2 px, float k) {
    float y = exp(-k * max(p.x, 0.0));
    // 陡的地方按竖直距离画会变细，除以斜率换成到曲线的像素距离
    float dist = abs(p.y - y) / length(vec2(k * y * px.x, px.y));
    return smoothstep(3.0, 0.0, dist) * step(0.0, p.x);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 四周留一点边：横轴 d 从 -0.05 到 1.05，纵轴从 -0.1 到 1.1
    vec2 p = vec2(uv.x * 1.1 - 0.05, uv.y * 1.2 - 0.1);
    vec2 px = vec2(1.1, 1.2) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 0 和 1 两条横线，d = 0 一条竖线
    float grid = min(min(abs(p.y), abs(p.y - 1.0)) / px.y, abs(p.x) / px.x);
    col = mix(col, vec3(0.35), smoothstep(1.5, 0.0, grid));
    col = mix(col, vec3(1.0, 0.6, 0.2), curve(p, px, 3.0));
    col = mix(col, vec3(0.3, 0.75, 1.0), curve(p, px, 8.0));
    col = mix(col, vec3(0.85, 0.45, 0.95), curve(p, px, 20.0));
    fragColor = vec4(col, 1.0);
}
```

## 光是加上去的

光会叠加：越叠越亮，不会把底下的颜色盖住。所以光晕用加法，而不是上一节的 mix：

```glsl
col += glowColor * glow;
```

加完某个通道可能超过 1，屏幕上按 1 显示，再亮也看不出来。所以光叠在暗的底色上最好看。

## 霓虹：一条细线发出的光

霓虹灯管就是一条细线加一圈光晕。把上一节描边的距离 `abs(d) - w` 当成「离灯管多远」，照样代进上面的式子：灯管上是负数，`max` 把它当 0，亮度是 1；往两边慢慢暗下去。想让灯管的芯更白，再用 mix 把细线本身盖成白色。

## 这一节的练习

三道填空依次是：圆的光晕、把光加到底色上、圆环的霓虹光。挑战是一个霓虹灯管做的圆角矩形。
