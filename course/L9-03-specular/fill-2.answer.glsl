// 填空 2：高光
// 目标：半程向量是 iLightDir 和 view 加起来再 normalize；spec 是法线和它的点积，小于 0 取 0，再取 40 次方
// 现在 spec 是 0，看着像石膏

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);
    // TODO 开始
    vec3 halfway = normalize(iLightDir + view);
    float spec = pow(max(dot(normal, halfway), 0.0), 40.0);
    // TODO 结束
    vec3 col = vec3(0.1, 0.45, 0.4) * (0.2 + 0.8 * diff) + spec * 0.8;
    fragColor = vec4(col, 1.0);
}
