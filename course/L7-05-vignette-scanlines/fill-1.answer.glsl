// 填空 1：扫描线
// 目标：一行像素亮（乘 1.0）、一行暗（乘 0.6）：lines = 0.8 + 0.2 × sin(这一行的 fragCoord.y × 3.14159)
// 现在 lines 是 1，没有扫描线

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 col = texture(iChannel0, uv).rgb;
    // TODO 开始
    float lines = 0.8 + 0.2 * sin(fragCoord.y * 3.14159);
    // TODO 结束
    col *= lines;
    fragColor = vec4(col, 1.0);
}
