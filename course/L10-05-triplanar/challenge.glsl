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
    vec3 p = pos * 2.5;
    vec3 side = texture(iChannel0, p.zy).rgb;
    vec3 top = texture(iChannel0, p.xz).rgb;
    vec3 front = texture(iChannel0, p.xy).rgb;
    vec3 w = pow(abs(normal), vec3(4.0));
    w /= w.x + w.y + w.z;
    vec3 col = side * w.x + top * w.y + front * w.z;
    float moss = smoothstep(0.35, 0.55, normal.y + (fbm3(pos * 10.0) - 0.45) * 1.2);
    col = mix(col, vec3(0.22, 0.36, 0.1) * (0.6 + 0.8 * fbm3(pos * 30.0)), moss);
    float diff = max(dot(normal, iLightDir), 0.0);
    fragColor = vec4(col * (0.3 + 0.7 * diff), 1.0);
}
