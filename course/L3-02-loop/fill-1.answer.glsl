// 填空 1：走到头再从头来
// 目标：一个点每 2 秒从左边（x = −0.8）匀速走到右边（x = 0.8），走到头立刻回到左边重新走；t = 0 时在最左边
// 现在 t 固定是 0，点停在最左边

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    // TODO 开始
    float t = fract(iTime / 2.0);
    // TODO 结束
    float x = mix(-0.8, 0.8, t);
    float shape = smoothstep(px, -px, sdCircle(p - vec2(x, 0.0), 0.12));
    vec3 col = mix(vec3(0.08, 0.09, 0.12), vec3(0.35, 0.85, 0.55), shape);
    fragColor = vec4(col, 1.0);
}
