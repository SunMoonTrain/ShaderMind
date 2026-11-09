// 填空 3：把四个数混起来
// 目标：先按 u.x 把下边的 a、b 和上边的 c、d 各混一次，再按 u.y 把这两个结果混起来
// 现在只返回了左下角的 a，还是一格一个颜色

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    // TODO 开始
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    // TODO 结束
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float n = noise(uv * 6.0);
    fragColor = vec4(vec3(n), 1.0);
}
