// 填空 3：硬边的高光
// 目标：spec 在 0.5 以下 spot 是 0，0.55 以上是 1
// 现在高光边上是一圈模糊的光

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 halfway = normalize(iLightDir + view);
    float lit = smoothstep(0.1, 0.12, dot(normal, iLightDir));
    float spec = pow(max(dot(normal, halfway), 0.0), 40.0);
    // TODO 开始
    float spot = smoothstep(0.5, 0.55, spec);
    // TODO 结束
    vec3 col = mix(vec3(0.45, 0.12, 0.25), vec3(0.95, 0.35, 0.4), lit);
    col = mix(col, vec3(1.0), spot);
    fragColor = vec4(col, 1.0);
}
