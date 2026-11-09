// 填空 1：四个角的随机数
// 目标：a、b、c、d 分别是格点 i、i + (1, 0)、i + (0, 1)、i + (1, 1) 上的随机数（用 hash12）
// 现在四个角都取了 i 上的数，混出来还是一格一个颜色

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    // TODO 开始
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    // TODO 结束
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float n = noise(uv * 6.0);
    fragColor = vec4(vec3(n), 1.0);
}
