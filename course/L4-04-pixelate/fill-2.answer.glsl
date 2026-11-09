// 填空 2：按屏幕像素定格子
// 目标：每格 6 × 6 个屏幕像素（不管画面多大），一格里的像素都取这一格中心的颜色
// 现在 cell 就是 uv，画面没被切开

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec2 cell = (floor(fragCoord / 6.0) + 0.5) * 6.0 / iResolution.xy;
    // TODO 结束
    vec3 col = texture(iChannel0, cell).rgb;
    fragColor = vec4(col, 1.0);
}
