void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float band = smoothstep(0.40, 0.45, uv.y) - smoothstep(0.55, 0.60, uv.y);
    vec3 col = band * vec3(1.0, 0.8, 0.3);
    fragColor = vec4(col, 1.0);
}
