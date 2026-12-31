// 填空 2：叠成分形噪声
// 目标：循环里每层做三件事：value 加上 amplitude 乘 valueNoise3(p)；p 乘 2；amplitude 乘 0.5
// 现在循环是空的，结果是 0

// 公共函数库里的哈希、三维值噪声（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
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

float cloud(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
        // TODO 开始
        value += amplitude * valueNoise3(p);
        p *= 2.0;
        amplitude *= 0.5;
        // TODO 结束
    }
    return value;
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float n = cloud(pos * 5.0);
    fragColor = vec4(vec3(smoothstep(0.25, 0.7, n)), 1.0);
}
