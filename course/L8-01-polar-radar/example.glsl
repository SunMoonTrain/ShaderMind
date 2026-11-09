// 示例：雷达
// 单击 2.0 拖一拖，改转一圈要几秒；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    // 极坐标：离中心多远、在哪个方向（0 到 1，正右是 0，逆时针增加）
    float r = length(p);
    float a = fract(atan(p.y, p.x) / 6.28318);

    // 圆盘外面透明
    float disc = smoothstep(px, -px, r - 0.9);

    // 扫描线逆时针转；被扫过去多久，按 exp 衰减成尾巴
    float beam = fract(iTime / 2.0);
    float trail = exp(-6.0 * fract(beam - a));

    // 每隔 0.3 一圈距离环
    float rings = smoothstep(px, 0.0, abs(fract(r / 0.3 + 0.5) - 0.5) * 0.3);

    vec3 col = vec3(0.02, 0.12, 0.05) + vec3(0.1, 0.8, 0.3) * (0.7 * trail + 0.3 * rings);
    fragColor = vec4(col, disc);
}
