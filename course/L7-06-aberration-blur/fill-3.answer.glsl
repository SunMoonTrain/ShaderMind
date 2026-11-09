// 填空 3：一下一下地冲
// 目标：模糊的强度 strength 随时间在 0 到 0.2 之间来回：0.1 + 0.1 × sin(iTime × 2.0)
// 现在 strength 固定是 0.15

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 dir = uv - 0.5;
    // TODO 开始
    float strength = 0.1 + 0.1 * sin(iTime * 2.0);
    // TODO 结束
    vec3 col = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        col += texture(iChannel0, uv - dir * strength * float(i) / 8.0).rgb;
    }
    col /= 8.0;
    fragColor = vec4(col, 1.0);
}
