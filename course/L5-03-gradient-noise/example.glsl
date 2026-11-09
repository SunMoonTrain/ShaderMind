// 示例：大理石
// 单击 6.0 拖一拖改纹路扭得多厉害，单击 10.0 改条纹的疏密；这里随便改，不会保存

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）
vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

// 梯度噪声：四个格点各取一个随机方向，点乘「格点指到这里」的偏移，再平滑地混起来
float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = dot(hash22(i) * 2.0 - 1.0, f);
    float b = dot(hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0, f - vec2(1.0, 0.0));
    float c = dot(hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0, f - vec2(0.0, 1.0));
    float d = dot(hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0, f - vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv * 4.0;

    // 直条纹 sin(p.x × 10) 的相位里加上噪声，条纹就弯成了大理石的纹路
    float v = 0.5 + 0.5 * sin(p.x * 10.0 + noise(p) * 6.0);

    vec3 col = mix(vec3(0.25, 0.22, 0.20), vec3(0.95, 0.93, 0.90), v);
    fragColor = vec4(col, 1.0);
}
