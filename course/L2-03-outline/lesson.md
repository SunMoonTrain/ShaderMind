先看「示例」：一个圆只剩一圈轮廓线。单击 `0.03` 拖一拖，线跟着变粗变细。

## abs(d)：不管里外，只看离边多远

d 在边里面是负的、外面是正的。取绝对值 `abs(d)` 之后，里外都变成正数，只剩「离边多远」。离边不超过 w 的地方，就是一条宽 2w 的线：

$$
d_{\text{线}} = \lvert d \rvert - w
$$

把它当成一个新的距离场，照样用 smoothstep 画：`smoothstep(px, -px, abs(d) - w)`。圆、矩形、拼起来的形状都一样，有距离场就能描边。

## 往外描、往里描

`abs(d) - w` 这条线骑在边上，一半在里一半在外。想让线整个在形状外面，就先把边往外挪 w 再描：`abs(d - w) - w`；整个在里面就是 `abs(d + w) - w`。

下图三个圆一样大，淡红的细线是原来的边；黄色的线从左到右是骑在边上、往外描、往里描：

```figure 320x150
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    vec3 col = vec3(0.08, 0.10, 0.15);
    float w = 0.05;
    for (int i = 0; i < 3; i++) {
        float d = sdCircle(p - vec2(-1.3 + 1.3 * float(i), 0.0), 0.5);
        float shift = i == 1 ? w : (i == 2 ? -w : 0.0);
        col = mix(col, vec3(0.22, 0.32, 0.48), smoothstep(px, -px, d));
        col = mix(col, vec3(1.0, 0.85, 0.35), smoothstep(px, -px, abs(d - shift) - w));
        col = mix(col, vec3(1.0, 0.35, 0.35), smoothstep(1.2 * px, 0.0, abs(d)));
    }
    fragColor = vec4(col, 1.0);
}
```

## 填充加描边：一层一层叠

先画填充，再把描边盖上去：

```glsl
vec3 col = mix(bg, fillColor, fill);   // 第一层：填充
col = mix(col, lineColor, line);       // 第二层：描边盖在上面
```

后画的盖住先画的。好看的特效大多是这样几层简单的东西叠起来的，第 6 级会专门讲怎么叠。

## 这一节的练习

三道填空依次是：给圆描一圈骑在边上的线、给矩形往外描边、把填充和描边叠起来。挑战是一枚有内描边和白色圆环的徽章。
