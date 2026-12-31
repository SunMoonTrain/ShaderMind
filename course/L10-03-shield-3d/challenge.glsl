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
    vec3 view = normalize(iCameraPos - pos);
    vec3 n = gl_FrontFacing ? normal : -normal;
    float rim = pow(1.0 - max(dot(n, view), 0.0), 2.0);
    float flow = smoothstep(0.45, 0.65, fbm3(pos * 6.0 - vec3(0.0, iTime * 0.6, 0.0)));
    vec3 hit = normalize(vec3(0.3, 0.4, -0.8)) * 0.5;
    float since = fract(iTime / 2.0) * 2.0;
    float ring = smoothstep(0.05, 0.0, abs(length(pos - hit) - since * 0.7)) * exp(-1.2 * since);
    vec3 col = mix(vec3(0.15, 0.5, 1.0), vec3(0.85, 0.97, 1.0), max(rim, ring));
    float a = 0.08 + 0.7 * rim + 0.2 * flow + ring;
    if (!gl_FrontFacing) a *= 0.4;
    fragColor = vec4(col, a);
}
