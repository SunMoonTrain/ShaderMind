// 填空 3：往外走的波纹
// 目标：明暗相间的一圈圈环，亮度 = 0.5 + 0.5 × sin(20 × 离中心的距离 − 4 × iTime)
// 离中心越远，同一个亮环越晚才到，所以环在往外走；现在亮度固定是 0.5，一片灰

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    // TODO 开始
    float wave = 0.5 + 0.5 * sin(length(p) * 20.0 - iTime * 4.0);
    // TODO 结束
    vec3 col = mix(vec3(0.05, 0.10, 0.20), vec3(0.40, 0.80, 1.00), wave);
    fragColor = vec4(col, 1.0);
}
