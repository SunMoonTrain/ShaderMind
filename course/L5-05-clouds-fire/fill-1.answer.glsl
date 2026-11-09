// 填空 1：云的浓淡
// 目标：n 是往左漂的分形噪声；云 = smoothstep(0.45, 0.75, n)：n 低于 0.45 没有云，高于 0.75 是浓云，中间平滑过渡
// 现在 cloud 直接等于 n，整片天灰蒙蒙的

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
    float n = fbm(uv * 3.0 + vec2(iTime * 0.1, 0.0));
    // TODO 开始
    float cloud = smoothstep(0.45, 0.75, n);
    // TODO 结束
    vec3 sky = mix(vec3(0.45, 0.70, 0.95), vec3(0.15, 0.40, 0.85), uv.y);
    vec3 col = mix(sky, vec3(1.0), cloud);
    fragColor = vec4(col, 1.0);
}
