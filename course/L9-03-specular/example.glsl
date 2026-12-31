// 示例：塑料球
// 左键转动，看亮斑怎么走；单击 60.0 拖一拖，改光滑程度；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);

    // 光的方向和视线方向的正中间，法线越贴近它，越能看到光源的倒影
    vec3 halfway = normalize(iLightDir + view);
    float spec = pow(max(dot(normal, halfway), 0.0), 60.0);

    vec3 col = vec3(0.15, 0.4, 0.8) * (0.2 + 0.8 * diff);
    col += spec * 0.8;
    fragColor = vec4(col, 1.0);
}
