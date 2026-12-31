// 示例：大理石球
// 转到背后看，没有接缝；单击 10.0 拖一拖，改纹路有多乱；这里随便改，不会保存

// 公共函数库里的哈希、三维值噪声、三维分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）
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
    // 条纹的位置被噪声推来推去，直的变成弯的
    float vein = abs(sin(pos.x * 8.0 + fbm3(pos * 4.0) * 10.0));
    // 靠近 0 的地方是深色的细纹
    vec3 col = mix(vec3(0.35, 0.38, 0.45), vec3(0.95, 0.94, 0.9), smoothstep(0.0, 0.5, vein));

    float diff = max(dot(normal, iLightDir), 0.0);
    fragColor = vec4(col * (0.3 + 0.7 * diff), 1.0);
}
