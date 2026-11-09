// 示例：雷达波纹
// 单击 speed = 0.5 里的数拖一拖改快慢；这里随便改，不会保存

// 一圈波纹：t 是这一轮走到了百分之几，半径跟着变大，亮度跟着变淡
float ring(vec2 p, float t, float px) {
    float d = abs(length(p) - 0.8 * t) - 0.015;
    return smoothstep(px, -px, d) * (1.0 - t);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    float speed = 0.5;                       // 每秒走半轮，也就是每 2 秒一轮
    float t1 = fract(iTime * speed);         // 0 到 1，走到头跳回 0
    float t2 = fract(iTime * speed + 0.5);   // 和 t1 错开半轮

    vec3 col = vec3(0.02, 0.05, 0.04);
    col += vec3(0.3, 1.0, 0.5) * (ring(p, t1, px) + ring(p, t2, px));
    fragColor = vec4(col, 1.0);
}
