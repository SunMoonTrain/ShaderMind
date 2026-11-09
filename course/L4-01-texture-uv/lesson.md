先看「示例」：一面砖墙铺满画面，慢慢往左滚。单击 `2.0` 拖一拖，砖块变密变疏。从这一级起课页会用到图，题目说明下面写着每个纹理槽放的是哪张图。

## texture：按坐标去图里取色

前三级的颜色都是算出来的。`texture(iChannel0, uv)` 换了个来源：到放在 iChannel0 里的那张图上，按坐标 uv 取一个颜色。取回来的是 vec4，用 `.rgb` 拿颜色那三个数。

图上的坐标也是 0 到 1：(0, 0) 是图的左下角，(1, 1) 是右上角，和画面的 uv 一样。所以

```glsl
vec2 uv = fragCoord / iResolution.xy;
vec3 col = texture(iChannel0, uv).rgb;
```

就是把整张图原样铺满画面。

## 先改坐标再取色

关键在于：**取色之前可以先把坐标改掉**。每个像素还在原来的位置，只是去图上别的地方取色。

- `uv + vec2(0.25, 0.0)`：每个像素都去右边 0.25 的地方取色，看起来图往**左**挪了 0.25。取色点和图走的方向相反
- `uv * 2.0`：坐标跑到 0 到 2，图在画面里缩小一半
- `uv * 0.5`：只取图的左下四分之一，放大一倍
- `(uv - 0.5) * 2.0 + 0.5`：以画面中心为准缩小一半。先挪到中心、缩放、再挪回去，和第 2 级挪圆心是一个思路

让坐标随时间变（第 3 级的滚动），图就动起来：`uv + vec2(iTime * 0.1, 0.0)` 让图每秒往左走 0.1。

## 出了 0 到 1：repeat 和 clamp

`uv * 2.0` 会取到 1 以外的坐标。图只有 0 到 1 那么大，外面取到什么，由纹理槽的设置决定：

- **repeat**：从另一头接着取，图一张张铺下去。这一节的砖墙就是 repeat，而且上下、左右都能无缝接上
- **clamp**：一直取最边上那一圈像素的颜色，往外拉出一道道条纹

Unity 里贴图的 Wrap Mode 也是这两种（另外还有镜像着铺的 Mirror）。下图左边是 repeat、右边是 clamp，坐标都从 −0.5 到 1.5，黄框是 0 到 1 那一块：

```figure 320x160
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左右两格，坐标都从 -0.5 到 1.5
    float w = iResolution.x / 2.0;
    float i = floor(fragCoord.x / w);
    vec2 local = vec2(fragCoord.x - i * w, fragCoord.y);
    vec2 uv = local / vec2(w, iResolution.y) * 2.0 - 0.5;
    vec2 st = uv;
    if (i > 0.5) {
        // 这一节的槽是 repeat；右格把坐标夹在最边上一圈像素的中心上，效果和槽设成 clamp 一样
        vec2 edgeTexel = 0.5 / iChannelResolution[0].xy;
        st = clamp(uv, edgeTexel, 1.0 - edgeTexel);
    }
    vec3 col = texture(iChannel0, st).rgb;
    // 黄框：0 到 1 那一块的边
    float px = 2.0 / min(w, iResolution.y);
    col = mix(col, vec3(1.0, 0.85, 0.3), smoothstep(1.5 * px, 0.5 * px, abs(sdBox(uv - 0.5, vec2(0.5)))));
    // 两格之间的分隔线
    col = mix(col, vec3(0.1), step(local.x, 1.0) * i);
    fragColor = vec4(col, 1.0);
}
```

## 这一节的练习

三道填空依次是：把砖墙原样铺满画面、铺成 3×3、铺成 2×2 并往右滚。挑战是以画面中心为准把砖墙缩小，再往左下滚。
