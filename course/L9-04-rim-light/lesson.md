先看「示例」：一个深色的圆环，轮廓上镶着一圈蓝光。转一转，光始终贴着你看到的边。单击 `3.0` 拖一拖，改这圈光有多宽。

第 7 级的能量护盾也是「越靠边越亮」，那时是算到圆心的距离，只对圆有用。换成法线和视线，任何模型都行，所以这一节用圆环。

## 轮廓在哪

正对着你的地方，法线和视线是同一个方向，点积是 1。越往边上，表面越侧过去；到了轮廓上，法线和视线正好垂直，点积是 0。反过来就是「离轮廓有多近」：

$$
\text{rim} = \big(1 - \max(\vec n \cdot \vec v,\ 0)\big)^{p}
$$

次方 p 的作用和高光一样，把亮的范围往轮廓上收。下图 p 从左到右是 1、3、8：

```figure 330x110
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 3 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    float e = k < 0.5 ? 1.0 : (k < 1.5 ? 3.0 : 8.0);
    float rim = pow(1.0 - max(dot(n, v), 0.0), e);
    col = vec3(0.05, 0.07, 0.1) + vec3(0.3, 0.7, 1.0) * rim;
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

真实的东西也这样：从侧面看，水面和玻璃会突然变得很亮，这叫**菲涅耳效应**。

## 加上去，不是混上去

边缘光是额外的光，**加**在算好的颜色上：

```glsl
col += vec3(0.3, 0.7, 1.0) * rim;
```

## 只留受光的那一边

一整圈都亮，像在发光。只想让它像背后有一盏灯，就再乘一个和光有关的数，让背光那边的轮廓暗下去：

```glsl
rim *= smoothstep(-0.2, 0.6, dot(normal, iLightDir));
```

## 这一节的练习

三道填空依次是：算出边缘光、加到颜色上、只留受光的一边。挑战是游戏里选中角色时的提示：一圈金色的光一明一暗。
