// 填空 2：扫描的尾巴
// 目标：扫描线每 2 秒逆时针转一圈，现在在 beam 的方向；这一点被扫过去多久是 fract(beam − a)（刚扫过是 0，越往后越大）；trail = exp(-6.0 × 被扫过去多久)
// 现在 trail 是 0，没有扫描

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float disc = smoothstep(px, -px, length(p) - 0.9);
    float a = fract(atan(p.y, p.x) / 6.28318);
    float beam = fract(iTime / 2.0);
    // TODO 开始
    float trail = exp(-6.0 * fract(beam - a));
    // TODO 结束
    vec3 col = vec3(0.02, 0.12, 0.05) + vec3(0.1, 0.8, 0.3) * trail;
    fragColor = vec4(col, disc);
}
