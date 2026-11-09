// 示例：受击闪白
// 单击 6.0 拖一拖，改闪白退得多快；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 精灵图在 iChannel0：颜色是 s.rgb，透明度是 s.a（四周是透明的）
    vec4 s = texture(iChannel0, uv);

    // 每 2 秒挨一下打：挨打之后过了多久，按 exp 衰减，一闪就退
    float since = fract(iTime / 2.0) * 2.0;
    float flash = exp(-6.0 * since);

    // 只把颜色往白色混，透明度照原样
    vec3 col = mix(s.rgb, vec3(1.0), flash);
    fragColor = vec4(col, s.a);
}
