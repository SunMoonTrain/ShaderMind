// 填空 2：光晕的 alpha
// 目标：半径 0.25 的圆，颜色是 col；圆里不透明（a = 1），圆外按 exp(−8 × 离边的距离) 慢慢变透明
// 现在 a 处处是 1，整张画面都不透明

// 公共函数库里的圆距离场：锁定不能改，直接调用
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.25);
    vec3 col = vec3(0.4, 1.0, 0.6);
    // TODO 开始
    float a = exp(-8.0 * max(d, 0.0));
    // TODO 结束
    fragColor = vec4(col, a);
}
