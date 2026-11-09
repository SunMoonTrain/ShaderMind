// 示例：圆角矩形
// 单击 0.12 拖一拖改圆角，单击 vec2 拖动改大小；这里随便改，不会保存

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    vec2 size = vec2(0.7, 0.3);   // 半宽、半高
    float r = 0.12;               // 圆角半径

    // 先缩小 r 再往外扩 r：大小不变，四个角变圆
    float d = sdBox(p, size - r) - r;

    float shape = smoothstep(px, -px, d);
    vec3 col = mix(vec3(0.08, 0.10, 0.15), vec3(0.30, 0.70, 0.95), shape);
    fragColor = vec4(col, 1.0);
}
