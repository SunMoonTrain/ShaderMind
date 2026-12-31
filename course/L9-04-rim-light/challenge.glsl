void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 2.5);
    float pulse = 0.65 + 0.35 * sin(iTime * 4.0);
    vec3 col = vec3(0.2, 0.32, 0.38) * (0.25 + 0.75 * diff);
    col += vec3(1.0, 0.75, 0.25) * rim * pulse * 1.4;
    fragColor = vec4(col, 1.0);
}
