// 填空 2：流光什么时候在哪
// 目标：亮带的位置 pos 每 2 秒一轮：t = 0 时是 −1.5，匀速走到 1.5，然后从头再来
// pos 在 −0.9 到 0.9 左右时亮带才照得到卡片（卡片横着占 −0.7 到 0.7，斜线上下还各斜出一点），亮带走在外面的那段时间就是两次扫光之间的停顿；现在 pos 固定是 0，亮带停在卡片中间

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float card = smoothstep(px, -px, sdBox(p, vec2(0.7, 0.45) - 0.08) - 0.08);
    // TODO 开始
    float pos = fract(iTime / 2.0) * 3.0 - 1.5;
    // TODO 结束
    float band = smoothstep(0.15, 0.0, abs(p.x - 0.5 * p.y - pos));
    vec3 col = mix(vec3(0.08, 0.09, 0.12), vec3(0.85, 0.65, 0.25), card);
    col += vec3(1.0, 0.95, 0.8) * band * card * 0.7;
    fragColor = vec4(col, 1.0);
}
