// 示例：起波的圆环
// 单击 0.04 拖一拖，改鼓得多高；单击 25.0 改波的疏密；这里随便改，不会保存

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    // 每个顶点沿自己的法线走，走多少跟着高度和时间变
    pos += normal * 0.04 * sin(pos.y * 25.0 - iTime * 4.0);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.35, 0.75, 0.9) * (0.25 + 0.75 * diff);
    fragColor = vec4(col, 1.0);
}
