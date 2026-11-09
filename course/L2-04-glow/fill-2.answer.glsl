// 填空 2：把光加到底色上
// 目标：深蓝的底色 bg 上，一团橙色的光（颜色 glowColor，亮度 glow）；光是加上去的，不是 mix
// glow 已经算好了

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    vec3 bg = vec3(0.05, 0.08, 0.20);
    vec3 glowColor = vec3(1.00, 0.55, 0.20);
    float d = sdCircle(p, 0.3);
    float glow = exp(-6.0 * max(d, 0.0));
    // TODO 开始
    vec3 col = bg + glowColor * glow;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
