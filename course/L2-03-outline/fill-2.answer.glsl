// 填空 2：给矩形往外描边
// 目标：半宽 0.5、半高 0.3 的矩形外面一圈白线，线宽 0.08，整条线都在矩形外面（内侧正好贴着矩形的边）
// 矩形本身和其余地方都是黑的
// 抗锯齿照讲解里的写法：smoothstep(px, -px, 线的距离)

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdBox(p, vec2(0.5, 0.3));
    // TODO 开始
    float line = smoothstep(px, -px, abs(d - 0.04) - 0.04);
    // TODO 结束
    fragColor = vec4(vec3(line), 1.0);
}
