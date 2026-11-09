void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 orange = vec3(1.00, 0.55, 0.20);
    vec3 pink = vec3(0.90, 0.40, 0.55);
    vec3 blue = vec3(0.15, 0.20, 0.45);
    vec3 col = mix(orange, pink, clamp(uv.y * 2.0, 0.0, 1.0));
    col = mix(col, blue, clamp(uv.y * 2.0 - 1.0, 0.0, 1.0));
    fragColor = vec4(col, 1.0);
}
