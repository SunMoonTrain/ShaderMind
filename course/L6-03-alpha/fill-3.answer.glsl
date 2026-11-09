// 填空 3：每 2 秒淡出一次
// 目标：光晕的 alpha 再乘一个 fade：每 2 秒一轮，刚开始时 fade = 1（最不透明），到这一轮结束降到 0；也就是 1 − 这一轮的进度
// 现在 fade 是 1，光晕不会淡出

// 公共函数库里的圆距离场：锁定不能改，直接调用
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.25);
    vec3 col = vec3(1.0, 0.5, 0.9);
    float a = exp(-8.0 * max(d, 0.0));
    // TODO 开始
    float fade = 1.0 - fract(iTime / 2.0);
    // TODO 结束
    fragColor = vec4(col, a * fade);
}
