// 填空 1：往右流的条纹
// 目标：竖条纹每秒往右走 0.3；条纹本身的样子已经写好了（0.5 + 0.5 * sin(x * 20.0)），只要算出挪过的坐标 x
// 现在 x 就是 p.x，条纹不动

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    // TODO 开始
    float x = p.x - iTime * 0.3;
    // TODO 结束
    float stripes = 0.5 + 0.5 * sin(x * 20.0);
    vec3 col = mix(vec3(0.10, 0.12, 0.18), vec3(0.35, 0.65, 0.95), stripes);
    fragColor = vec4(col, 1.0);
}
