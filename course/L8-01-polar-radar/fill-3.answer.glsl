// 填空 3：距离环
// 目标：每隔 0.3 一圈细线（r = 0.3、0.6、0.9）：离最近一圈的距离是 |fract(r / 0.3 + 0.5) − 0.5| × 0.3；rings 在这个距离是 0 时为 1，到一个像素 px 时降到 0
// 现在 rings 是 0，看不到环

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float r = length(p);
    float disc = smoothstep(px, -px, r - 0.9);
    float a = fract(atan(p.y, p.x) / 6.28318);
    float trail = exp(-6.0 * fract(fract(iTime / 2.0) - a));
    // TODO 开始
    float dr = abs(fract(r / 0.3 + 0.5) - 0.5) * 0.3;
    float rings = smoothstep(px, 0.0, dr);
    // TODO 结束
    vec3 col = vec3(0.02, 0.12, 0.05) + vec3(0.1, 0.8, 0.3) * (0.7 * trail + 0.3 * rings);
    fragColor = vec4(col, disc);
}
