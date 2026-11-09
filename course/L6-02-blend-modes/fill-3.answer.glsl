// 填空 3：叠加出对比
// 目标：底层和暖色的 layer 按叠加模式合：底层暗于 0.5 的通道按 2 × 底层 × layer，亮的按 1 − 2(1 − 底层)(1 − layer)
// 现在是原图

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 base = texture(iChannel0, uv).rgb;
    vec3 layer = vec3(0.65, 0.55, 0.45);
    // TODO 开始
    vec3 col = mix(2.0 * base * layer, 1.0 - 2.0 * (1.0 - base) * (1.0 - layer), step(0.5, base));
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
