// 填空 2：挪了圆心的圆
// 目标：圆心在 (0.3, 0.2)、半径 0.4 的白色圆，背景黑

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    // TODO 开始
    float d = length(p - vec2(0.3, 0.2)) - 0.4;
    // TODO 结束
    float shape = smoothstep(px, -px, d);
    fragColor = vec4(vec3(shape), 1.0);
}
