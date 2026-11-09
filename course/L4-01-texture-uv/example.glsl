// 示例：滚动的砖墙
// 单击 2.0 拖一拖改砖块的密度，单击 0.1 改滚动的快慢；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 先改坐标：乘 2 铺成 2×2，再随时间把取色点往右挪，图就往左滚
    vec2 st = uv * 2.0 + vec2(iTime * 0.1, 0.0);

    // 再取色：到 iChannel0 那张图上按 st 取颜色
    vec3 col = texture(iChannel0, st).rgb;
    fragColor = vec4(col, 1.0);
}
