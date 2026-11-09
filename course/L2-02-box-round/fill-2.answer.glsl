// 填空 2：圆角矩形
// 目标：中心在原点、半宽 0.6、半高 0.35 的白色矩形，四个角是半径 0.15 的圆角（整体大小不变），背景黑

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    // TODO 开始
    float d = sdBox(p, vec2(0.6, 0.35) - 0.15) - 0.15;
    // TODO 结束
    float shape = smoothstep(px, -px, d);
    fragColor = vec4(vec3(shape), 1.0);
}
