void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 base = texture(iChannel0, uv).rgb;
    float v = smoothstep(0.25, 0.75, length(uv - 0.5));
    vec3 col = base * (1.0 - 0.7 * v);
    float pulse = 0.5 + 0.5 * sin(iTime * 6.0);
    vec3 red = vec3(0.9, 0.1, 0.1) * v * pulse;
    col = 1.0 - (1.0 - col) * (1.0 - red);
    fragColor = vec4(col, 1.0);
}
