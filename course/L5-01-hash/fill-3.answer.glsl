// 填空 3：每半秒换一套颜色
// 目标：拍数 = floor(iTime × 2)，每半秒加 1；种子 = cell + 拍数 × (7, 13)，每过一拍所有格子换一套颜色
// 现在种子就是 cell，颜色一直不变

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，直接调用
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 cell = floor(uv * 10.0);
    // TODO 开始
    vec2 seed = cell + floor(iTime * 2.0) * vec2(7.0, 13.0);
    // TODO 结束
    vec3 col = vec3(hash12(seed), hash12(seed + 17.0), hash12(seed + 59.0));
    fragColor = vec4(col, 1.0);
}
