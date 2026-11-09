先看「示例」：画面每隔一会儿猛地一震，然后很快停下，像角色挨了一下。单击 `0.03` 拖一拖，改震的幅度。

## 整张图一起挪

抖动和前几节不一样：所有像素挪得**一样**，只是挪的量随时间乱变。第 3 级的 sin 就够用：x 和 y 各用一个快慢不同的 sin，合起来就是没什么规律的乱晃：

```glsl
vec2 shake = vec2(sin(iTime * 47.0), sin(iTime * 61.0 + 1.3));
```

47 和 61 都很大，一秒钟来回七八次以上，看起来就是「震」；两个数不一样，x 和 y 不会同步来回，晃得才乱。

## 挨一下，慢慢停

震屏一般是挨打、爆炸那一下最猛，然后很快停下。用第 3 级的 fract 做「每隔一段时间挨一下」，强度用 1 − 进度：

```glsl
float t = fract(iTime / 1.5);   // 每 1.5 秒挨一下
float strength = 1.0 - t;       // 刚挨的时候最猛，到下一下之前停住
```

想让它停得更快，再平方一下：`(1.0 - t) * (1.0 - t)`。下图横轴是时间（0 到 3 秒），橙线是 x 方向的晃动 sin(47t) 乘上 1 − 进度，虚线是它的上下边界：

```figure 320x150
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴时间从 -0.1 到 3.1 秒，纵轴从 -1.3 到 1.3
    vec2 p = vec2(uv.x * 3.2 - 0.1, uv.y * 2.6 - 1.3);
    vec2 px = vec2(3.2, 2.6) / iResolution.xy;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // 0 那条横线；每隔 1.5 秒一条竖线，是挨一下的时刻
    float lines = min(abs(p.y) / px.y, abs(p.x - 1.5 * floor(p.x / 1.5 + 0.5)) / px.x);
    col = mix(col, vec3(0.3), smoothstep(1.5, 0.0, lines));
    float on = step(0.0, p.x) * step(p.x, 3.0);
    float k = 1.0 - fract(p.x / 1.5);
    // 虚线：上下边界 ±(1 − 进度)，斜率是 -1/1.5
    float edge = min(abs(p.y - k), abs(p.y + k)) / length(vec2(px.x / 1.5, px.y));
    col = mix(col, vec3(0.5), smoothstep(2.0, 0.5, edge) * step(0.5, fract(p.x * 12.0)) * on);
    // 橙线：sin(47t) × (1 − 进度)；竖直距离按斜率换算成到线的像素距离
    float y = sin(47.0 * p.x) * k;
    float slope = 47.0 * cos(47.0 * p.x) * k - sin(47.0 * p.x) / 1.5;
    float dist = abs(p.y - y) / length(vec2(slope * px.x, px.y));
    col = mix(col, vec3(1.0, 0.6, 0.2), smoothstep(2.0, 0.5, dist) * on);
    fragColor = vec4(col, 1.0);
}
```

## 先放大一点，边上才不露馅

画面一挪，取色点就会跑出 0 到 1。这一节的图是 clamp，跑出去的地方会拉出一道道最边上的颜色，很难看。办法是先以中心为准把画面放大一点（第 4 级第 1 节的缩放），给晃动留出余地：

```glsl
vec2 st = (uv - 0.5) * 0.9 + 0.5;   // 只取中间 90%，四边各留 0.05
```

只要晃的幅度不超过留出来的 0.05，取色点就不会出界。

## 这一节的练习

两道填空依次是：让画面不停地乱晃、让它挨一下之后慢慢停下。挑战是完整的受击震屏：放大留边、平方衰减、每 1.2 秒挨一下。
