void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 c = uv - 0.5;
    vec2 st = 0.5 + c * (1.0 + 0.3 * dot(c, c));
    float inside = step(0.0, st.x) * step(st.x, 1.0) * step(0.0, st.y) * step(st.y, 1.0);
    vec3 col = texture(iChannel0, st).rgb * inside;
    float v = smoothstep(0.35, 0.75, length(c));
    col *= 1.0 - 0.7 * v;
    float y = 1.0 - fract(iTime / 2.0);
    float band = smoothstep(0.08, 0.0, abs(st.y - y));
    col += 0.15 * band * inside;
    fragColor = vec4(col, 1.0);
}
