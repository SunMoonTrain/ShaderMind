// 填空 1：给格子编号
// 目标：画面横竖各切成 10 格，每格一个随机灰度；种子是这一格的整数编号（左下角那格是 (0, 0)）
// 现在 cell 固定是 (0, 0)，整个画面是同一个灰

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec2 cell = floor(uv * 10.0);
    // TODO 结束
    float v = hash12(cell);
    fragColor = vec4(vec3(v), 1.0);
}
