// 示例：卡片上的流光
// 单击 iTime / 2.0 里的 2.0 拖一拖改扫光的间隔，单击 0.15 改亮带的宽窄；这里随便改，不会保存

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    // 圆角卡片
    float card = smoothstep(px, -px, sdBox(p, vec2(0.7, 0.45) - 0.08) - 0.08);

    // 亮带在哪：每 2 秒从 -1.5 扫到 1.5；卡片只占中间一段，所以两次之间有停顿
    float pos = fract(iTime / 2.0) * 3.0 - 1.5;

    // 亮带的样子：沿着 x - 0.5y = pos 这条斜线，离线越近越亮
    float band = smoothstep(0.15, 0.0, abs(p.x - 0.5 * p.y - pos));

    vec3 col = mix(vec3(0.08, 0.09, 0.12), vec3(0.85, 0.65, 0.25), card);
    col += vec3(1.0, 0.95, 0.8) * band * card * 0.7;   // 只亮在卡片上，光是加上去的
    fragColor = vec4(col, 1.0);
}
