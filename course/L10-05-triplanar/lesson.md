先看「示例」：一个贴着砖墙图的圆环，砖块大小处处一样，也没有接缝。单击 `2.0` 拖一拖，改砖块的大小。

石头、地形这类东西，常常没有好好展开的 uv，直接按 uv 贴图会拉长、挤扁、对不上缝。**三平面贴图**干脆不用 uv。

## 像投影仪一样投上去

拿位置的 x、y 当贴图坐标，就像在正面放了一台投影仪，把图投到模型上：

```glsl
vec3 front = texture(iChannel0, pos.xy * 2.0).rgb;
```

正对着投影仪的地方很好。侧着的地方就坏了：表面一路往里走，x 却几乎不变，取到的都是同一个颜色，图被拉成一条条的。

办法是放三台投影仪，从三个方向各投一次：从前后投用 `pos.xy`，从左右投用 `pos.zy`，从上下投用 `pos.xz`。每个地方挑正对着它的那台。

## 按朝向混起来

正对着哪台，看法线。法线的 x 大，就是朝左右，用从左右投的；y 大用从上下投的；z 大用从前后投的。朝左还是朝右没关系，所以取绝对值：

```glsl
vec3 w = pow(abs(normal), vec3(4.0));
w /= w.x + w.y + w.z;
```

取 4 次方，大的更大，小的更小，交界的地方就窄，不会糊成一片。再除以三个的和，加起来正好是 1，混出来不会变亮变暗。下图是一个球上的三个权重（红绿蓝分别是左右、上下、前后），左边没取次方，右边取了 4 次方：

```figure 320x160
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着 2 格，每格一个从正面看的球：半径 1，朝着你的是 −z
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y * 1.15;
    float r = length(p);
    vec3 n = vec3(p, -sqrt(max(1.0 - r * r, 0.0)));
    vec3 l = normalize(vec3(0.6, 0.6, -0.55));
    vec3 v = vec3(0.0, 0.0, -1.0);
    vec3 col = vec3(0.0);
    // 稍微转一转，三个方向都看得到
    vec3 q = vec3(0.8 * n.x + 0.6 * n.z, n.y, -0.6 * n.x + 0.8 * n.z);
    q = vec3(q.x, 0.88 * q.y - 0.47 * q.z, 0.47 * q.y + 0.88 * q.z);
    vec3 w = k < 0.5 ? abs(q) : pow(abs(q), vec3(4.0));
    col = w / (w.x + w.y + w.z);
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

最后三张图各乘各的权重，加起来：

```glsl
vec3 col = side * w.x + top * w.y + front * w.z;
```

## 这一节的练习

三道填空依次是：从左右再投一张、算出三个权重、混起来。挑战是一个朝上的地方长了青苔的石环，用到第 9 级的漫反射和噪声。
