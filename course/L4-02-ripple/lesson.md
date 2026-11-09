先看「示例」：画面像水面一样，一圈圈波纹从中心往外荡。单击 `0.012` 拖一拖，波纹变强变弱。

上一节的「改坐标」对所有像素都一样：整张图一起挪、一起缩放。如果**每个像素挪得不一样**，图就被扭弯了。扭曲效果说穿了就是这一句：

$$
\text{颜色} = \text{texture}\big(\text{uv} + \text{偏移}(\text{uv},\ t)\big)
$$

## 往哪推、推多少

水波从中心往外传，所以取色点沿着「离开中心的方向」推：

- 方向：`p = uv - 0.5` 是从画面中心指向这个像素的向量，除以它的长度 d 就是方向。离中心太近时 d 很小，用 `max(d, 0.001)` 防止除以 0
- 推多少：用第 3 级往外走的波，`0.012 * sin(d * 40.0 - iTime * 4.0)`。正的时候往外推，负的时候往里拉，一圈正一圈负，就是一圈圈的波纹

下图左边是「推多少」：灰色是不动，亮的往外推，暗的往里拉；右边是按它推过之后取到的画面。为了看清，幅度放大到了 0.03：

```figure 320x160
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格
    float w = iResolution.x / 2.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y);
    vec2 p = uv - 0.5;
    float d = length(p);
    float amount = 0.03 * sin(d * 40.0);
    vec3 col;
    if (i < 0.5) {
        // 左：推多少
        col = vec3(0.5 + amount / 0.06);
    } else {
        // 右：推过之后取色
        col = texture(iChannel0, uv + p / max(d, 0.001) * amount).rgb;
    }
    // 两格之间的分隔线
    col = mix(col, vec3(0.1), step(local.x, 1.0) * i);
    fragColor = vec4(col, 1.0);
}
```

## 幅度要小

偏移按 uv 算，0.012 只是画面宽度的 1.2%，在 256 像素的画面里大约 3 个像素，已经能看出明显的波纹。幅度一大，取色点跑得太远，图就碎了。这一节的图是 clamp：推到画面外面去的取色点会取最边上一圈的颜色。

## 让波纹越远越弱

真实的水波离中心越远越弱。给幅度再乘一个随距离变小的数，比如 `exp(-d * 3.0)`（第 2 级外发光的那种衰减），远处就平静下来。

## 这一节的练习

三道填空依次是：算出往外推的方向、让一圈圈的偏移往外走、让波纹越远越弱。挑战是游戏里常见的冲击波：一圈扭曲从中心扩出去，越扩越淡。
