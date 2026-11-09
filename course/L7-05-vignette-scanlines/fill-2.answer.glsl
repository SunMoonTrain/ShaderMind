// 填空 2：暗角
// 目标：v 是离画面中心多远：距离在 0.35 以内是 0，到 0.75 升到 1，中间平滑过渡；颜色乘 1 − 0.7 × v，四角暗下去
// 现在 v 是 0，四角不暗

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 col = texture(iChannel0, uv).rgb;
    col *= 0.8 + 0.2 * sin(fragCoord.y * 3.14159);
    // TODO 开始
    float v = smoothstep(0.35, 0.75, length(uv - 0.5));
    // TODO 结束
    col *= 1.0 - 0.7 * v;
    fragColor = vec4(col, 1.0);
}
