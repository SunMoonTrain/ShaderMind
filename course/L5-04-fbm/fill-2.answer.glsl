// 填空 2：海和陆地
// 目标：h 是分形噪声（海拔）；h 低于 0.45 是海，高于 0.45 是陆地，交界处用 smoothstep(0.44, 0.46, h) 过渡
// 现在整张图都是海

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
    float h = fbm(uv * 4.0);
    vec3 sea = vec3(0.10, 0.30, 0.60);
    vec3 land = vec3(0.30, 0.60, 0.25);
    // TODO 开始
    vec3 col = mix(sea, land, smoothstep(0.44, 0.46, h));
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
