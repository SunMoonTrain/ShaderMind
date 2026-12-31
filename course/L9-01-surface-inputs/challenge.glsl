void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 col = vec3(0.45, 0.35, 0.28);
    col *= mix(0.35, 1.0, smoothstep(-0.8, 0.2, normal.y));
    col = mix(col, vec3(0.95, 0.97, 1.0), smoothstep(0.35, 0.5, normal.y));
    col = mix(col, vec3(0.9, 0.4, 0.1), smoothstep(0.02, 0.015, abs(pos.y)));
    fragColor = vec4(col, 1.0);
}
