// 填空 1：后面一层的四个角
// 目标：high 和 low 的算法一样，只是四个角的 z 都加 1
// 现在 high 直接用了 low，噪声沿 z 方向是一段一段的

// 公共函数库里的哈希（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
float hash13(vec3 p) {
    vec3 p3 = fract(p * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float low = mix(
        mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
    // TODO 开始
    float high = mix(
        mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
    // TODO 结束
    return mix(low, high, u.z);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float n = noise3(pos * 8.0);
    fragColor = vec4(vec3(n), 1.0);
}
