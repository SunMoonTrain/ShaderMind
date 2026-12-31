void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    float breathe = 0.03 * sin(iTime * 2.0);
    float wave = 0.03 * sin(uv.x * 6.28318 * 8.0 - iTime * 5.0);
    pos += normal * (breathe + wave);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(1.0, 0.55, 0.4) * (0.25 + 0.75 * diff);
    fragColor = vec4(col, 1.0);
}
