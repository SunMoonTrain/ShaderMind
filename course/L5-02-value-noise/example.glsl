// 示例：流动的岩浆
// 单击 5.0 拖一拖改起伏的疏密，单击 0.4 改往上流的快慢；这里随便改，不会保存

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// 值噪声：四个角的随机数，按平滑的权重先左右、再上下混起来
float noise(vec2 p) {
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

    // 放大成 5 格；取色点往下挪，起伏就往上流
    float n = noise(uv * 5.0 + vec2(0.0, -iTime * 0.4));

    // 暗红到亮橙，用 smoothstep 把中间的对比拉开一点
    vec3 col = mix(vec3(0.25, 0.02, 0.0), vec3(1.0, 0.6, 0.1), smoothstep(0.2, 0.8, n));
    fragColor = vec4(col, 1.0);
}
