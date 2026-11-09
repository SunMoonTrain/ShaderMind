// 填空 2：径向模糊
// 目标：第 i 个点（i 是 0 到 7）从 uv 往中心挪 dir × 0.15 × i / 8，8 个点的颜色平均
// 现在 8 个点都在 uv，没有糊

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 dir = uv - 0.5;
    vec3 col = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        // TODO 开始
        vec2 st = uv - dir * 0.15 * float(i) / 8.0;
        // TODO 结束
        col += texture(iChannel0, st).rgb;
    }
    col /= 8.0;
    fragColor = vec4(col, 1.0);
}
