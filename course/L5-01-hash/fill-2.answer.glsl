// 填空 2：每格一个随机颜色
// 目标：红、绿、蓝各用一个随机数，种子分别是 cell、cell + 17、cell + 59
// 现在三个通道用的是同一个随机数，所以是灰的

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
    vec3 col = vec3(hash12(cell), hash12(cell + 17.0), hash12(cell + 59.0));
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
