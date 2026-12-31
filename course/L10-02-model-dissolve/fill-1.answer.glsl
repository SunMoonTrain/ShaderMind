// 填空 1：把像素丢掉
// 目标：d 小于 0 的像素用 discard 丢掉
// 现在是一个完整的球

// 公共函数库里的哈希、三维值噪声、三维分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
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

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float d = fbm3(pos * 6.0) - 0.42;
    // TODO 开始
    if (d < 0.0) discard;
    // TODO 结束
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.55, 0.65, 0.7) * (0.3 + 0.7 * diff);
    fragColor = vec4(col, 1.0);
}
