// 示例：精灵溶解
// 单击 6.0 拖一拖，改噪声的疏密；这里随便改，不会保存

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
    vec4 s = texture(iChannel0, uv);

    // 每 3 秒烧一轮：进度从 0 走到 1
    float progress = fract(iTime / 3.0);
    // 每个点什么时候烧到：噪声比进度小的就烧掉了
    float n = fbm(uv * 6.0);
    float keep = smoothstep(-0.02, 0.02, n - progress);

    // 烧着的边：离正在烧的那条线越近越亮
    float edge = smoothstep(0.08, 0.0, abs(n - progress));
    vec3 col = mix(s.rgb, vec3(1.0, 0.5, 0.1), edge);

    // 只在精灵上烧：透明度乘上精灵自己的
    fragColor = vec4(col, s.a * max(keep, edge));
}
