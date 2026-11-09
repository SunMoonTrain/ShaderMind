void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float since = fract(iTime / 2.0) * 2.0;
    uv.x += 0.03 * sin(since * 30.0) * exp(-4.0 * since);
    vec4 s = texture(iChannel0, uv);
    float flash = exp(-5.0 * since);
    vec3 col = mix(s.rgb, vec3(1.0, 0.25, 0.25), flash);
    fragColor = vec4(col, s.a);
}
