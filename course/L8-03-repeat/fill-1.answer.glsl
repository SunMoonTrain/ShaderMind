// 填空 1：铺满一屏
// 目标：画面横竖各分成 6 格，g = uv × 6；每格里自己的坐标 q = fract(g) − 0.5（格子中心是 0，四边是 ±0.5）
// 现在 q 是整张画面的坐标（uv − 0.5），只画出一个圆

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float cpx = 6.0 / iResolution.y;   // 一个像素在格子里有多长
    vec2 g = uv * 6.0;
    // TODO 开始
    vec2 q = fract(g) - 0.5;
    // TODO 结束
    float shape = smoothstep(cpx, -cpx, length(q) - 0.3);
    vec3 col = mix(vec3(0.10, 0.11, 0.16), vec3(0.35, 0.55, 0.95), shape);
    fragColor = vec4(col, 1.0);
}
