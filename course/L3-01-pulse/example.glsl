// 示例：呼吸的圆
// 单击 3.0 拖一拖改呼吸的快慢，单击 0.1 改呼吸的幅度；工具栏的「暂停」「归零」管时间；这里随便改，不会保存

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    // iTime 是从开始到现在的秒数；sin 让半径在 0.3 和 0.5 之间来回
    float r = 0.4 + 0.1 * sin(iTime * 3.0);

    float d = sdCircle(p, r);
    vec3 col = mix(vec3(0.06, 0.07, 0.10), vec3(0.95, 0.45, 0.35), smoothstep(px, -px, d));
    fragColor = vec4(col, 1.0);
}
