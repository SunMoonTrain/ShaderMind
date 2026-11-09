// 示例：能量护盾
// 单击 4.0 拖一拖，改边上亮得多集中；这里随便改，不会保存

// 公共函数库里的圆距离场、哈希、值噪声和分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    // 护盾是半径 0.8 的圆
    float d = sdCircle(p, 0.8);
    float inside = smoothstep(px, -px, d);

    // 越靠边越亮：到球心的距离除以半径，再 4 次方
    float rim = pow(clamp(length(p) / 0.8, 0.0, 1.0), 4.0);
    // 外面一圈淡光
    float glow = exp(-12.0 * max(d, 0.0));
    // 里面往下流的纹路：分形噪声取 0.5 到 0.75 那一段
    float flow = smoothstep(0.5, 0.75, fbm(p * 3.0 + vec2(0.0, iTime * 0.5)));

    vec3 col = mix(vec3(0.2, 0.6, 1.0), vec3(0.85, 0.95, 1.0), rim);
    float a = inside * (0.08 + 0.7 * rim + 0.3 * flow) + (1.0 - inside) * glow * 0.6;
    fragColor = vec4(col, a);
}
