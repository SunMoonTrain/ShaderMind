// 填空 1：切成 32 × 32 格
// 目标：画面横竖各切成 32 格，一格里的像素都取这一格中心的颜色
// 现在 cell 就是 uv，画面没被切开

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec2 cell = (floor(uv * 32.0) + 0.5) / 32.0;
    // TODO 结束
    vec3 col = texture(iChannel0, cell).rgb;
    fragColor = vec4(col, 1.0);
}
