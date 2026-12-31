void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 halfway = normalize(iLightDir + view);
    float diff = max(dot(normal, iLightDir), 0.0);
    float rubber = step(0.0, sin(pos.y * 30.0));
    vec3 base = mix(vec3(0.75, 0.08, 0.06), vec3(0.06, 0.06, 0.07), rubber);
    float spec = pow(max(dot(normal, halfway), 0.0), mix(120.0, 10.0, rubber));
    vec3 col = base * (0.2 + 0.8 * diff) + spec * mix(0.9, 0.2, rubber);
    fragColor = vec4(col, 1.0);
}
