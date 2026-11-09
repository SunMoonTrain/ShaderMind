先看「示例」：一条鱼形飞船，每 2 秒挨一下打，整个变白，再很快退回原色；背后的棋盘格说明它四周是透明的。单击 `6.0` 拖一拖，改闪白退得多快。

从这一级起是招式课：把前六级学的拼起来，做 2D 游戏里天天见的效果。每节标题上面写着它是**贴物体**的（材质贴在精灵或模型上）还是**全屏**的（整个画面的后期），以及主要用在游戏还是界面。

## 精灵在 iChannel0

游戏里的角色、敌人、子弹大多是**精灵**：一张四周透明的图。给精灵用的着色器，拿到的就是这张图。课里用 iChannel0 代替它（题目说明里写着「代替精灵」），按 uv 读出来：

```glsl
vec4 s = texture(iChannel0, uv);   // s.rgb 是颜色，s.a 是透明度
```

精灵四周 s.a 是 0。原样输出 `fragColor = s`，精灵就画出来了，透明的地方还是透明的（第 6 级的透明度）。到了 Unity 里，翻译会把 iChannel0 换成精灵渲染器自动给的那张图。

## 闪白：只混颜色

挨打时整个精灵变白：颜色往白色混，`mix(s.rgb, vec3(1.0), flash)`，flash 是 0 就是原样，1 就是全白。透明度要照原样输出 `s.a`：要是把整个 vec4 往白色混，透明的地方也会变白，精灵就成了一块白方块。

下面四格从左到右，flash 依次是 0、1/3、2/3、1：

```figure 320x80
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成四格，flash 依次是 0、1/3、2/3、1
    float w = iResolution.x / 4.0;
    float k = floor(fragCoord.x / w);
    vec2 uv = vec2(fragCoord.x - k * w, fragCoord.y) / vec2(w, iResolution.y);
    vec4 s = texture(iChannel0, uv);
    float flash = k / 3.0;
    vec3 col = mix(s.rgb, vec3(1.0), flash);
    fragColor = vec4(col, s.a);
}
```

## 一闪就退

每 2 秒挨一下：挨打之后过了多久是 `since = fract(iTime / 2.0) * 2.0`（第 3 级的循环）。flash 用 `exp(-6.0 * since)`：刚挨打时是 1，0.5 秒以后只剩 0.05，和第 4 级抖动的衰减一样。6.0 越大退得越快。

下图横轴是时间（0 到 4 秒），纵轴是 flash：

```figure 320x120
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 横轴时间 0 到 4 秒，纵轴 flash 从 -0.1 到 1.1
    float t = uv.x * 4.0;
    float y = uv.y * 1.2 - 0.1;
    float px = 1.2 / iResolution.y;
    vec3 col = vec3(0.09, 0.10, 0.12);
    // flash = 0 和 1 两条横线、每 2 秒一条竖线
    float grid = min(min(abs(y), abs(y - 1.0)), abs(t - 2.0) * iResolution.x / 4.0 * px);
    col = mix(col, vec3(0.35), smoothstep(1.5 * px, 0.0, grid));
    float since = fract(t / 2.0) * 2.0;
    float flash = exp(-6.0 * since);
    // 陡的地方线会变细：竖直距离除以 sqrt(1 + 斜率²)，换成到线的距离（斜率按屏幕像素算）
    float slope = -6.0 * flash * (iResolution.y / 1.2) / (iResolution.x / 4.0);
    float dist = abs(y - flash) / sqrt(1.0 + slope * slope);
    col = mix(col, vec3(1.0, 0.8, 0.3), smoothstep(3.0 * px, 0.0, dist));
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

三道填空依次是：把精灵原样画出来、往白色混、让它每 2 秒闪一下。挑战是敌人挨打：抖一下、闪红，再退回去。
