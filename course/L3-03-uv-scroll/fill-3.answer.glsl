// 填空 3：斜着的亮带
// 目标：亮带沿着 x − 0.5·y = pos 这条斜线（像「/」）；离线（按 x − 0.5·y 和 pos 差多少算）0.15 以内发亮，线上最亮，往外柔和地暗到 0
// 柔和的过渡用 smoothstep 做；现在 band 是 0，卡片上没有流光

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float card = smoothstep(px, -px, sdBox(p, vec2(0.7, 0.45) - 0.08) - 0.08);
    float pos = fract(iTime / 2.0) * 3.0 - 1.5;
    // TODO 开始
    float band = smoothstep(0.15, 0.0, abs(p.x - 0.5 * p.y - pos));
    // TODO 结束
    vec3 col = mix(vec3(0.08, 0.09, 0.12), vec3(0.85, 0.65, 0.25), card);
    col += vec3(1.0, 0.95, 0.8) * band * card * 0.7;
    fragColor = vec4(col, 1.0);
}
