// 示例：左边是云，右边是火
// 单击 0.48 拖一拖改云的多少，单击 1.2 改火往上卷的快慢；这里随便改，不会保存

// 公共函数库里的哈希、值噪声和分形噪声（哈希的出处和许可见 course/THIRD-PARTY.md）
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
    vec3 col;
    if (uv.x < 0.5) {
        // 云：分形噪声往左漂，只留浓的地方，叠到天空上
        float n = fbm(vec2(uv.x * 2.0, uv.y) * 3.0 + vec2(iTime * 0.1, 0.0));
        float cloud = smoothstep(0.48, 0.75, n);
        vec3 sky = mix(vec3(0.45, 0.70, 0.95), vec3(0.15, 0.40, 0.85), uv.y);
        col = mix(sky, vec3(1.0), cloud);
    } else {
        // 火：噪声往上卷，越往上越弱，再按亮度上色
        float n = fbm(vec2((uv.x - 0.5) * 8.0, uv.y * 3.0 - iTime * 1.2));
        float flame = n * (1.0 - uv.y) * 2.0;
        col = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.1, 0.4, flame));
        col = mix(col, vec3(1.0, 0.45, 0.0), smoothstep(0.4, 0.7, flame));
        col = mix(col, vec3(1.0, 0.9, 0.4), smoothstep(0.7, 1.0, flame));
    }
    fragColor = vec4(col, 1.0);
}
