// 填空 2：外面一圈光
// 目标：glow = exp(-12.0 * max(d, 0.0))，球外越远越淡；透明度 a = 球里的 inside × (0.1 + 0.8 × rim)，再加上球外的 (1 − inside) × glow × 0.6
// 现在 a 只有球里那一份，球外没有光

// 公共函数库里的圆距离场、哈希、值噪声和分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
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
    float d = sdCircle(p, 0.8);
    float inside = smoothstep(px, -px, d);
    float rim = pow(clamp(length(p) / 0.8, 0.0, 1.0), 4.0);
    vec3 col = mix(vec3(0.2, 0.6, 1.0), vec3(0.85, 0.95, 1.0), rim);
    // TODO 开始
    float glow = exp(-12.0 * max(d, 0.0));
    float a = inside * (0.1 + 0.8 * rim) + (1.0 - inside) * glow * 0.6;
    // TODO 结束
    fragColor = vec4(col, a);
}
