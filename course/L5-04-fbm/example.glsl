// 示例：分形噪声
// 单击 rough = 0.5 里的数拖一拖改每层幅度乘几（越大越糙）；这里随便改，不会保存

// 公共函数库里的哈希和值噪声（哈希的出处和许可见 course/THIRD-PARTY.md）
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

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv * 4.0 + vec2(iTime * 0.1, 0.0);

    float rough = 0.5;   // 每层幅度乘几：越大小起伏越明显

    // 叠 5 层：每层频率翻倍、幅度乘 rough
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= rough;
    }
    fragColor = vec4(vec3(value), 1.0);
}
