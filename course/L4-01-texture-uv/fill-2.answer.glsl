// 填空 2：铺成 3×3
// 目标：砖墙在画面里横竖各铺 3 份（这一节的纹理槽是 repeat，坐标出了 0 到 1 会接着铺）
// 现在 st 就是 uv，只铺了 1 份

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec2 st = uv * 3.0;
    // TODO 结束
    vec3 col = texture(iChannel0, st).rgb;
    fragColor = vec4(col, 1.0);
}
