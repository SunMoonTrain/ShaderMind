先看「示例」：画面下半部分像隔着一层热空气，轻轻地左右晃，越往下晃得越厉害。单击 `0.008` 拖一拖，改晃的幅度。

## 取色点只左右摆

热浪只把取色点**左右**挪，挪多少随高度和时间变：

```glsl
float offset = 0.008 * sin(uv.y * 60.0 - iTime * 6.0);
vec3 col = texture(iChannel0, uv + vec2(offset, 0.0)).rgb;
```

- sin 里是 `uv.y`：同一行的像素挪得一样，不同的行挪得不一样，竖直的线就变成了波浪线；横着的线左右挪了还是那条线，看不出变化
- 减去 `iTime * 6.0`：第 3 级讲过，减去时间的波会往前走，这里是往 y 变大的方向，也就是往上飘，像热气往上冒
- 60 越大波浪越密，6 越大飘得越快

## 越靠近地面越强

热浪贴着地面最明显，往上就淡了。给幅度乘一个随高度变小的数：

```glsl
float strength = 1.0 - smoothstep(0.0, 0.6, uv.y);
```

画面底部（uv.y = 0）是 1，往上平滑地降到 0，0.6 以上就不晃了。下图左边是一张方格纸，右边按「越靠近底部越强」的热浪挪过（为了看清，幅度放大到了 0.03）：

```figure 320x160
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格
    float w = iResolution.x / 2.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    vec2 st = uv;
    if (i > 0.5) {
        float strength = 1.0 - smoothstep(0.0, 0.6, uv.y);
        st.x += 0.03 * strength * sin(uv.y * 60.0);
    }
    // 方格纸：每格 1/8，线宽约 1.5 个像素
    vec2 cell = abs(fract(st * 8.0 + 0.5) - 0.5) / 8.0 * vec2(w, iResolution.y);
    float line = 1.0 - smoothstep(0.5, 1.5, min(cell.x, cell.y));
    vec3 col = mix(vec3(0.12, 0.13, 0.16), vec3(0.9), line);
    // 两格之间的分隔线
    col = mix(col, vec3(0.45), step(local.x, 1.0) * i);
    fragColor = vec4(col, 1.0);
}
```

## 两层 sin 叠起来更自然

一层 sin 太规整，一看就是机器画的。再叠一层快慢、疏密都不一样的 sin，晃动就没那么有规律了：

```glsl
float wobble = sin(uv.y * 60.0 - iTime * 6.0) + 0.5 * sin(uv.y * 23.0 - iTime * 3.7);
```

这是做「随机感」最省事的办法；真正的噪声在第 5 级。

## 这一节的练习

两道填空依次是：让竖线变成往上飘的波浪线、让越靠近地面晃得越厉害。挑战是火堆上方的一柱热浪。

> 热浪只左右挪，横着的边挪了看不出来，竖着的楼边最明显。挑战按缩小再模糊后的图判，挪得少的那一层 sin 写没写，判定分辨不出来，照题面写全就好。
