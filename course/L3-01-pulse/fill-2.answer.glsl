// 填空 2：按节拍呼吸
// 目标：圆的半径在 0.25 和 0.45 之间来回，周期 2 秒；t = 0 时是 0.35，接着先变大
// 现在半径固定是 0.35，圆不动

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    // TODO 开始
    float r = 0.35 + 0.1 * sin(iTime * 6.2832 / 2.0);
    // TODO 结束
    float shape = smoothstep(px, -px, sdCircle(p, r));
    vec3 col = mix(vec3(0.06, 0.07, 0.10), vec3(0.95, 0.45, 0.35), shape);
    fragColor = vec4(col, 1.0);
}
