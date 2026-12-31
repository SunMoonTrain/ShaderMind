// 课程公共函数库的正本：噪声、距离场这些基础函数。
// 题目、答案、示例用到哪个函数，就把它原样抄进那个文件的锁定区（不放进 TODO 区）；
// 校验脚本（npm run check-course）会确认抄进去的和这里逐字一致。

// ---------------------------------------------------------------- 第 2 级：距离场

// 圆的有向距离场：圆心在原点、半径 r；圆里面是负的，边上是 0，外面是正的
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

// 矩形的有向距离场：中心在原点，b 是半宽和半高；矩形里面是负的
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// ---------------------------------------------------------------- 第 5 级：随机和噪声

// hash12、hash22 出自 Dave Hoskins 的 Hash without Sine（https://www.shadertoy.com/view/4djSRW），
// MIT 许可，Copyright (c) 2014 David Hoskins，许可全文见 course/THIRD-PARTY.md。不用 sin，各显卡算出来一样。
// 输入要用整数格点（floor 出来的格子编号）：同一个格点永远得到同一个数，相邻格点的数毫无关系。

// 哈希：格点 p → 一个 0 到 1 的随机数
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// 哈希：格点 p → 两个 0 到 1 的随机数
vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

// 值噪声：四个格点各取一个随机数，格子里按平滑的权重插值；结果在 0 到 1 之间（第 5 级第 2 节）
float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 梯度噪声：四个格点各取一个随机方向，和「格点到这里」的偏移做点积，再平滑地插值；格点上正好是 0，结果大约在 -1 到 1 之间（第 5 级第 3 节）
float gradientNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = dot(hash22(i) * 2.0 - 1.0, f);
    float b = dot(hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
    float c = dot(hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
    float d = dot(hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0, f - vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 分形噪声：5 层值噪声叠起来，每层频率翻倍、幅度减半；结果在 0 到 0.97 之间（第 5 级第 4 节）
float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

// ---------------------------------------------------------------- 第 8 级：换坐标系

// 旋转：把 p 绕原点逆时针转 a 弧度（第 8 级第 2 节）
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// ---------------------------------------------------------------- 第 9 级：三维的噪声

// hash13 也出自 Dave Hoskins 的 Hash without Sine，许可同 hash12

// 哈希：三维格点 p → 一个 0 到 1 的随机数
float hash13(vec3 p) {
    vec3 p3 = fract(p * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

// 三维值噪声：格子八个角的随机数，按平滑的权重依次沿 x、y、z 混起来；结果在 0 到 1 之间（第 9 级第 5 节）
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

// 三维分形噪声：4 层三维值噪声叠起来，每层频率翻倍、幅度减半；结果在 0 到 0.94 之间（第 9 级第 5 节）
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
