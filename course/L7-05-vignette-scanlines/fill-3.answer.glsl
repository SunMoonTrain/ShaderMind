// 填空 3：滚动的亮带
// 目标：亮带的位置 y 每 2 秒从上（1）滚到下（0）：y = 1 − fract(iTime / 2.0)；band 在 uv.y 正好等于 y 时是 1，离开 0.08 降到 0
// 现在 band 是 0，没有亮带

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 col = texture(iChannel0, uv).rgb;
    col *= 0.8 + 0.2 * sin(fragCoord.y * 3.14159);
    col *= 1.0 - 0.7 * smoothstep(0.35, 0.75, length(uv - 0.5));
    // TODO 开始
    float y = 1.0 - fract(iTime / 2.0);
    float band = smoothstep(0.08, 0.0, abs(uv.y - y));
    // TODO 结束
    col += 0.12 * band;
    fragColor = vec4(col, 1.0);
}
