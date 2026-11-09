// 填空 3：铺成 2×2，往右滚
// 目标：砖墙横竖各铺 2 份，整面墙每秒往右走 0.25 个画面宽（取色点往左挪，图才往右走）
// 现在铺了 2×2，但是不动

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec2 st = (uv - vec2(iTime * 0.25, 0.0)) * 2.0;
    // TODO 结束
    vec3 col = texture(iChannel0, st).rgb;
    fragColor = vec4(col, 1.0);
}
