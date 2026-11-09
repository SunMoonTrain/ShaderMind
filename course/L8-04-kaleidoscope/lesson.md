先看「示例」：场景被折成六瓣，像几面镜子围成一圈，整个慢慢转，这是万花筒。游戏里拿它做眩晕、梦境、过场。单击 `6.0` 拖一拖，改分成几份。

## 镜像：把坐标折回去

对称不用画两遍，把坐标折回去就行：`p.x = abs(p.x)`。左半边 p.x 是负的，取绝对值以后和右半边一样，读到的就是右半边的颜色，左边成了右边的镜像。x、y 都取绝对值，就是上下左右四瓣。

## 按角度折：一份一份

想要六瓣，得按角度折。先换成极坐标（上一节教过，这里角度留着弧度，−π 到 π）：

```glsl
float r = length(p);
float a = atan(p.y, p.x);
a = mod(a, 6.28318 / 6.0);             // 折进第一份：0 到 60°
vec2 q = r * vec2(cos(a), sin(a));     // 换回 x、y
```

一份是 2π / 6。`mod` 把任何角度都变成 0 到一份之间，每一份读的都是第一份的内容。最后用 `r * vec2(cos(a), sin(a))` 换回 x、y，再去读屏幕（`q * 0.5 + 0.5` 换成 0 到 1 的 uv）。

## 对折：去掉接缝

只折不对折，每份的两条边一边是 0°、一边是 60°，读到的内容接不上，有一条接缝。真的万花筒是镜子，每份里还要对折：`a = abs(a - 一份的一半)`，一份的两半对称，边上就接上了。

下面三格从左到右：左右镜像、折成六份（看得见接缝）、再对折：

```figure 300x100
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：左右镜像、按角度折成六份、再对折
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 local = vec2(fragCoord.x - k * cw, fragCoord.y);
    vec2 p = (local * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    vec2 q = vec2(abs(p.x), p.y);
    if (k > 0.5) {
        float r = length(p);
        float a = mod(atan(p.y, p.x), 6.28318 / 6.0);
        if (k > 1.5) a = abs(a - 3.14159 / 6.0);
        q = r * vec2(cos(a), sin(a));
    }
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
```

角度在折之前加上 `iTime * 0.3`，折出来的花样就整个转起来。

## 这一节的练习

三道填空依次是：左右镜像、按角度折成六份、在一份里对折。挑战是一个八瓣、会转的万花筒，越往外越暗。
