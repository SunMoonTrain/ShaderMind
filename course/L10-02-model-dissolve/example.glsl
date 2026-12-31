// 示例：烧穿的球
// 转到洞口往里看；单击 0.06 拖一拖，改烧着的边有多宽；这里随便改，不会保存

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
    float n = fbm3(pos * 6.0);
    float progress = 0.42 - 0.2 * cos(iTime);

    // 噪声比进度小的地方丢掉
    float d = n - progress;
    if (d < 0.0) discard;

    // 内壁的法线朝外，背对着你，反过来用；再画暗一点
    vec3 facingNormal = gl_FrontFacing ? normal : -normal;
    float diff = max(dot(facingNormal, iLightDir), 0.0);
    vec3 col = vec3(0.7, 0.66, 0.6) * (0.2 + 0.8 * diff);
    if (!gl_FrontFacing) col *= 0.35;

    // 快要被丢掉的一圈发亮
    float edge = smoothstep(0.06, 0.0, d);
    col = mix(col, vec3(1.0, 0.5, 0.1) * 1.3, edge);
    fragColor = vec4(col, 1.0);
}
