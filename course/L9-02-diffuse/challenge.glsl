void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 key = vec3(0.85, 0.78, 0.68) * diff;
    vec3 ambient = mix(vec3(0.13, 0.10, 0.08), vec3(0.20, 0.27, 0.38), normal.y * 0.5 + 0.5);
    vec3 col = vec3(0.9, 0.87, 0.82) * (key + ambient);
    fragColor = vec4(col, 1.0);
}
