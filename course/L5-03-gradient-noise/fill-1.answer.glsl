// 填空 1：格点上的随机方向
// 目标：格点 i 上的方向 = hash22(i) 给的两个 0 到 1 的数，各换到 −1 到 1（乘 2 再减 1）
// 现在方向都是 0，点乘全是 0，画面一片灰

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

// 格点 i 上的随机方向
vec2 gradient(vec2 i) {
    // TODO 开始
    return hash22(i) * 2.0 - 1.0;
    // TODO 结束
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = dot(gradient(i), f);
    float b = dot(gradient(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(gradient(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(gradient(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float n = noise(uv * 6.0);
    fragColor = vec4(vec3(0.5 + 0.5 * n), 1.0);
}
