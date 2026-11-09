void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    float size = exp2(2.0 + floor(fract(iTime / 4.4) * 4.0));
    vec2 cell = (floor(fragCoord / size) + 0.5) * size / iResolution.xy;
    vec3 col = texture(iChannel0, cell).rgb;
    fragColor = vec4(col, 1.0);
}
