// 填空 1：圆的光晕
// 目标：半径 0.3 的圆里面全白，外面按 exp(-6 × 离边的距离) 慢慢暗下去

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.3);
    // TODO 开始
    float glow = exp(-6.0 * max(d, 0.0));
    // TODO 结束
    fragColor = vec4(vec3(glow), 1.0);
}
