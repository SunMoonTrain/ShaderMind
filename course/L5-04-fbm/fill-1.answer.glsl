// 填空 1：叠 5 层
// 目标：每一层加上 amplitude × valueNoise(p)，然后把频率翻倍（p 乘 2）、幅度减半（amplitude 乘 0.5），一共 5 层
// 现在每层都一样大、一样密，叠出来只是一层噪声乘了 2.5，大片发白

// 公共函数库里的哈希和值噪声（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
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
    vec2 p = uv * 4.0;
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        // TODO 开始
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
        // TODO 结束
    }
    fragColor = vec4(vec3(value), 1.0);
}
