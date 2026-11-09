// 填空 3：圆环的霓虹光
// 目标：半径 0.5 的圆的边上一条半宽 0.02 的灯管，灯管上 glow 是 1，往两边按 exp(-10 × 离灯管的距离) 暗下去
// 「离灯管多远」就是 abs(d) - 0.02；底色和光的颜色已经写好了

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    vec3 bg = vec3(0.02, 0.03, 0.06);
    vec3 neon = vec3(0.30, 1.00, 0.60);
    float d = sdCircle(p, 0.5);
    // TODO 开始
    float glow = exp(-10.0 * max(abs(d) - 0.02, 0.0));
    // TODO 结束
    vec3 col = bg + neon * glow;
    fragColor = vec4(col, 1.0);
}
