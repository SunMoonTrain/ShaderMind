// 填空 3：填充加描边
// 目标：深色背景 bg 上一个 fillColor 的圆角矩形，边上盖一圈 lineColor 的线
// fill 和 line 已经算好了；先画填充，再把描边盖上去

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    vec3 bg = vec3(0.08, 0.10, 0.15);
    vec3 fillColor = vec3(0.30, 0.55, 0.85);
    vec3 lineColor = vec3(1.00, 0.90, 0.60);
    float d = sdBox(p, vec2(0.6, 0.35) - 0.1) - 0.1;
    float fill = smoothstep(px, -px, d);
    float line = smoothstep(px, -px, abs(d) - 0.025);
    // TODO 开始
    vec3 col = mix(bg, fillColor, fill);
    col = mix(col, lineColor, line);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
