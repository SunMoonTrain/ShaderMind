// 填空 3：按噪声溶解
// 目标：n 是分形噪声，progress 每 2 秒从 0 走到 1；progress 超过 n 的地方换成砖墙：mask 随 progress − n 从 −0.02 到 0.02 平滑地从 0 升到 1
// 现在 mask 是 0，只看得见场景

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
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = texture(iChannel1, uv * 2.0).rgb;
    float progress = fract(iTime / 2.0);
    float n = fbm(uv * 5.0);
    // TODO 开始
    float mask = smoothstep(-0.02, 0.02, progress - n);
    // TODO 结束
    vec3 col = mix(a, b, mask);
    fragColor = vec4(col, 1.0);
}
