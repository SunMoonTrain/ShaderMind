void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 bottom = vec3(0.10, 0.20, 0.50);
    vec3 top = vec3(0.40, 0.70, 1.00);
    vec3 col = bottom + (top - bottom) * uv.y;
    fragColor = vec4(col, 1.0);
}
