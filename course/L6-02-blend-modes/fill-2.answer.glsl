// 填空 2：一团柔光
// 目标：右上角一团暖色的光 glow（已经算好），用滤色叠到场景上：1 − (1 − 底层)(1 − glow)
// 现在是原图

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 base = texture(iChannel0, uv).rgb;
    // 右上角一团光：离 (0.75, 0.75) 越近越亮，0.5 以外没有
    float light = smoothstep(0.5, 0.0, length(uv - vec2(0.75, 0.75)));
    vec3 glow = vec3(1.0, 0.8, 0.4) * light;
    // TODO 开始
    vec3 col = 1.0 - (1.0 - base) * (1.0 - glow);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
