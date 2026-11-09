// 填空 1：白天变夜晚
// 目标：用乘法把场景染成夜晚：每个通道各乘 vec3(0.35, 0.40, 0.75) 里对应的数
// 现在是原图

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 base = texture(iChannel0, uv).rgb;
    // TODO 开始
    vec3 col = base * vec3(0.35, 0.40, 0.75);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
