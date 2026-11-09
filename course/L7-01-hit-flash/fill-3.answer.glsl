// 填空 3：每 2 秒闪一下
// 目标：每 2 秒挨一下打；挨打之后过了多久 since = fract(iTime / 2.0) * 2.0；flash = exp(-6.0 * since)，刚挨打时是 1，很快退到 0
// 现在 flash 固定是 0，一直不闪

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec4 s = texture(iChannel0, uv);
    // TODO 开始
    float since = fract(iTime / 2.0) * 2.0;
    float flash = exp(-6.0 * since);
    // TODO 结束
    vec3 col = mix(s.rgb, vec3(1.0), flash);
    fragColor = vec4(col, s.a);
}
