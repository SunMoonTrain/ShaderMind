// 填空 3：一半光滑，一半粗糙
// 目标：pos.x 大于 0 的一半 shininess 是 150，另一半是 8
// 现在两边都是 8，一样粗糙

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 halfway = normalize(iLightDir + view);
    float diff = max(dot(normal, iLightDir), 0.0);
    // TODO 开始
    float shininess = mix(8.0, 150.0, step(0.0, pos.x));
    // TODO 结束
    float spec = pow(max(dot(normal, halfway), 0.0), shininess);
    vec3 col = vec3(0.45, 0.35, 0.2) * (0.2 + 0.8 * diff) + spec * 0.7;
    fragColor = vec4(col, 1.0);
}
