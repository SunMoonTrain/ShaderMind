// 示例：镶边的圆环
// 转一转，光始终贴着轮廓；单击 3.0 拖一拖，改光有多宽；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);

    // 法线和视线越垂直，越靠近轮廓
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 3.0);

    vec3 col = vec3(0.12, 0.13, 0.2) * (0.3 + 0.7 * diff);
    col += vec3(0.3, 0.7, 1.0) * rim;
    fragColor = vec4(col, 1.0);
}
