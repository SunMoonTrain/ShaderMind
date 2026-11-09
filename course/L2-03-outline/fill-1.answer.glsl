// 填空 1：给圆描一圈线
// 目标：半径 0.5 的圆的边上一条白线，线宽 0.06（骑在边上，里外各 0.03），其余是黑的
// 抗锯齿照讲解里的写法：smoothstep(px, -px, 线的距离)

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.5);
    // TODO 开始
    float line = smoothstep(px, -px, abs(d) - 0.03);
    // TODO 结束
    fragColor = vec4(vec3(line), 1.0);
}
