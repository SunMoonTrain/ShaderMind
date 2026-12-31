// 填空 1：胖瘦呼吸
// 目标：pos 沿 normal 走 0.05 * sin(iTime * 3.0)
// 现在顶点没动

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    // TODO 开始
    pos += normal * 0.05 * sin(iTime * 3.0);
    // TODO 结束
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.95, 0.6, 0.35) * (0.25 + 0.75 * diff);
    fragColor = vec4(col, 1.0);
}
