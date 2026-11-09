// 填空 1：一闪一闪的灯
// 目标：圆的亮度 b 在 0 和 1 之间来回：t = 0 时是 0.5，接着先变亮；快慢就是 sin(iTime) 本来的快慢（周期 2π 秒）
// 现在 b 固定是 0.5，灯不闪

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float shape = smoothstep(px, -px, sdCircle(p, 0.4));
    // TODO 开始
    float b = 0.5 + 0.5 * sin(iTime);
    // TODO 结束
    vec3 col = vec3(1.0, 0.8, 0.3) * shape * b;
    fragColor = vec4(col, 1.0);
}
