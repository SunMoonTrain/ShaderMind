void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 halfway = normalize(iLightDir + view);
    float d = dot(normal, iLightDir);
    vec3 col = vec3(0.25, 0.18, 0.42);
    col = mix(col, vec3(0.75, 0.35, 0.45), smoothstep(-0.1, -0.08, d));
    col = mix(col, vec3(1.0, 0.75, 0.5), smoothstep(0.45, 0.47, d));
    float spec = pow(max(dot(normal, halfway), 0.0), 80.0);
    col = mix(col, vec3(1.0), smoothstep(0.5, 0.55, spec));
    float facing = max(dot(normal, view), 0.0);
    col = mix(col, vec3(0.1, 0.06, 0.15), smoothstep(0.32, 0.28, facing));
    fragColor = vec4(col, 1.0);
}
