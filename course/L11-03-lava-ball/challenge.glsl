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

float bump(vec3 p) {
    return 0.25 * (fbm3(p * 5.0) - 0.45);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    vec3 side = normalize(cross(normal, abs(normal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 up = cross(side, normal);
    float e = 0.01;
    float h = bump(pos);
    float ds = (bump(pos + side * e) - h) / e;
    float du = (bump(pos + up * e) - h) / e;
    pos += normal * h;
    normal = normalize(normal - side * ds - up * du);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.22, 0.19, 0.2) * (0.2 + 0.8 * diff);
    float h = length(pos) - 0.5;
    float hot = smoothstep(0.0, -0.05, h);
    vec3 lava = mix(vec3(0.9, 0.15, 0.02), vec3(1.0, 0.75, 0.2), hot) * (0.8 + 0.2 * sin(iTime * 3.0));
    col = mix(col, lava, hot);
    fragColor = vec4(col, 1.0);
}
