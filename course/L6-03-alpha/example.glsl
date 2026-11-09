// 示例：透明背景上的光球
// 单击 6.0 拖一拖改光晕的宽窄；这里随便改，不会保存

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.25);

    // 颜色：固定的青色，不用先乘 alpha
    vec3 col = vec3(0.3, 0.9, 1.0);

    // alpha：圆里是 1，外面按指数衰减（第 2 级的外发光），远处就透明了
    float a = exp(-6.0 * max(d, 0.0));

    fragColor = vec4(col, a);
}
