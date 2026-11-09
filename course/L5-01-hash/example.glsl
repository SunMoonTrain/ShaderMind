// 示例：随机色块墙
// 单击 8.0 拖一拖改格子的多少，单击 2.0 改换颜色的快慢；这里随便改，不会保存

// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 这个像素在第几格：整数编号
    vec2 cell = floor(uv * 8.0);

    // 每半秒换一拍，拍数也放进种子
    vec2 seed = cell + floor(iTime * 2.0) * vec2(7.0, 13.0);

    // 三个不同的种子，三个互不相干的随机数
    vec3 col = vec3(hash12(seed), hash12(seed + 17.0), hash12(seed + 59.0));
    fragColor = vec4(col, 1.0);
}
