// 填空 2：给火上色
// 目标：从黑开始，flame 在 0.1 到 0.4 之间变成暗红 (0.6, 0.05, 0)，0.4 到 0.7 之间变成橙 (1, 0.45, 0)，0.7 到 1.0 之间变成亮黄 (1, 0.9, 0.4)；
// 每一段都用这一段的 smoothstep 当权重，在前一段的颜色上 mix
// 现在是灰度

// 公共函数库里的哈希、值噪声和分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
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
    vec2 uv = fragCoord / iResolution.xy;
    float n = fbm(vec2(uv.x * 4.0, uv.y * 3.0 - iTime * 1.2));
    float flame = n * (1.0 - uv.y) * 2.0;
    // TODO 开始
    vec3 col = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.1, 0.4, flame));
    col = mix(col, vec3(1.0, 0.45, 0.0), smoothstep(0.4, 0.7, flame));
    col = mix(col, vec3(1.0, 0.9, 0.4), smoothstep(0.7, 1.0, flame));
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
