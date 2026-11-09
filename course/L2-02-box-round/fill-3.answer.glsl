// 填空 3：把矩形挪到别处
// 目标：中心在 (-0.3, 0.2)、半宽 0.4、半高 0.25 的白色矩形（直角），背景黑

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    // TODO 开始
    float d = sdBox(p - vec2(-0.3, 0.2), vec2(0.4, 0.25));
    // TODO 结束
    float shape = smoothstep(px, -px, d);
    fragColor = vec4(vec3(shape), 1.0);
}
