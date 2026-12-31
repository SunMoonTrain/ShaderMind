// 填空 1：用噪声推出凹凸
// 目标：h 是 bump(pos)，顶点沿法线走 h
// 现在 h 是 0，是一个光滑的球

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
    // TODO 开始
    float h = bump(pos);
    // TODO 结束
    pos += normal * h;
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // 按离球心的远近上色：远的亮，近的暗
    float d = length(pos) - 0.5;
    fragColor = vec4(vec3(0.75, 0.65, 0.5) * clamp(d * 6.0 + 0.6, 0.0, 1.0), 1.0);
}
