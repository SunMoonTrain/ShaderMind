先看「示例」：一个球被一点点烧穿，从洞里看得到对面的内壁。单击 `0.06` 拖一拖，改烧着的边有多宽。

第 7 级的精灵溶解靠改透明度。模型上有更干脆的办法：不要的像素直接丢掉。

## discard：这个像素不画了

```glsl
if (d < 0.0) discard;
```

执行到 `discard`，这个像素就结束了，什么也不写，后面有什么就露出什么。丢掉的是**像素**，不是模型的一块，所以洞的边可以是任意形状。

丢哪些，看噪声。`d = n - progress`：噪声比进度小的先没。进度从 0 往上走，洞从噪声最暗的地方开始，越烧越大。噪声按 `pos` 取，洞就长在表面上。

## 快要没的那一圈发亮

d 刚过 0 的地方，就是马上要被烧掉的边。d 从 0 到 0.06 这一小段，从最亮变到不亮：

```glsl
float edge = smoothstep(0.06, 0.0, d);
```

## 看得到里面

球是空心的，洞里看见的是对面那一侧的**内壁**。程序会先画背面，再画正面，所以内壁照样执行你的代码。`gl_FrontFacing` 说的是现在画的是不是正面：

- 正面（外壁）是 true
- 背面（内壁）是 false，这时法线朝外，背对着你，打光要用反过来的 `-normal`

内壁照不到什么光，画暗一点，立体感就出来了。下图是进度 0.45 时的样子，左边内外一样亮，右边内壁是暗的：

```figure 340x170
float hash13(vec3 p) {
    vec3 p3 = fract(p * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

float valueNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float low = mix(
        mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
    float high = mix(
        mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
    return mix(low, high, u.z);
}

float fbm3(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
        value += amplitude * valueNoise3(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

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
    // 正面被烧掉的地方，看到的是对面的内壁：同一条视线，z 取反
    float d = fbm3(n * 2.5 + 4.0) - 0.45;
    vec3 base = vec3(0.7, 0.66, 0.6);
    if (d < 0.0) {
        vec3 back = vec3(n.xy, -n.z);
        d = fbm3(back * 2.5 + 4.0) - 0.45;
        col = d < 0.0 ? vec3(0.09, 0.10, 0.12) : base * (0.2 + 0.8 * max(dot(-back, l), 0.0)) * (k < 0.5 ? 1.0 : 0.3);
    } else {
        col = base * (0.2 + 0.8 * max(dot(n, l), 0.0));
    }
    if (d >= 0.0) col = mix(col, vec3(1.0, 0.5, 0.1), smoothstep(0.05, 0.0, d));
    float inside = smoothstep(1.0, 1.0 - 2.3 / iResolution.y, r);
    fragColor = vec4(mix(vec3(0.09, 0.10, 0.12), col, inside), 1.0);
}
```

## 这一节的练习

三道填空依次是：把像素丢掉、烧着的边、暗下来的内壁。挑战让球从上往下慢慢消失，再长回来。
