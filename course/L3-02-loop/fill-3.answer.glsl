// 填空 3：错开半轮的第二圈
// 目标：再加一圈一模一样的波纹，和第一圈错开半轮：第一圈刚冒出来时，第二圈正好长到一半
// 现在第二圈和第一圈重合，看起来只有一圈

// 一圈波纹：t 是这一轮走到了百分之几，半径跟着变大，亮度跟着变淡
float ring(vec2 p, float t, float px) {
    float d = abs(length(p) - 0.8 * t) - 0.02;
    return smoothstep(px, -px, d) * (1.0 - t);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float t1 = fract(iTime);
    // TODO 开始
    float t2 = fract(iTime + 0.5);
    // TODO 结束
    vec3 col = vec3(0.02, 0.05, 0.04);
    col += vec3(0.3, 1.0, 0.5) * (ring(p, t1, px) + ring(p, t2, px));
    fragColor = vec4(col, 1.0);
}
