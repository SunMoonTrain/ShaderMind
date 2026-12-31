// 填空 3：扫过去的亮带
// 目标：bandY 从 −0.7 走到 0.7，每秒走 0.4 个来回：fract(iTime * 0.4) 乘 1.4 减 0.7；band 是 exp(−25 × 到 bandY 的距离)
// 现在 band 是 0，没有亮带

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    float bandY = fract(iTime * 0.4) * 1.4 - 0.7;
    float band = exp(-25.0 * abs(pos.y - bandY));
    // TODO 结束
    vec3 col = mix(vec3(0.3, 0.6, 1.0), vec3(1.0), band);
    float a = 0.15 + 0.8 * band;
    if (!gl_FrontFacing) a *= 0.4;
    fragColor = vec4(col, a);
}
