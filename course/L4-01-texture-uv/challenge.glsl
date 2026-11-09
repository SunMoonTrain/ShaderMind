void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 st = (uv - 0.5 + vec2(0.1, 0.1) * iTime) * 3.0 + 0.5;
    vec3 col = texture(iChannel0, st).rgb;
    fragColor = vec4(col, 1.0);
}
