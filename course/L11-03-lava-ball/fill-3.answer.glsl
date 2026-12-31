// 填空 3：坑里的岩浆
// 目标：h 是离球心的距离减 0.5；hot 在 h 是 0 时是 0，到 −0.05 时升到 1
// 现在 hot 是 0，没有岩浆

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

// 表面往外鼓多少：分形噪声减去 0.45，有鼓有瘪
float bump(vec3 p) {
    return 0.25 * (fbm3(p * 5.0) - 0.45);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    pos += normal * bump(pos);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.3, 0.26, 0.25) * (0.3 + 0.7 * diff);
    // TODO 开始
    float h = length(pos) - 0.5;
    float hot = smoothstep(0.0, -0.05, h);
    // TODO 结束
    col = mix(col, vec3(1.0, 0.4, 0.05), hot);
    fragColor = vec4(col, 1.0);
}
