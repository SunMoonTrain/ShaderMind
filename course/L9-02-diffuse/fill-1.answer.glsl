// 填空 1：漫反射
// 目标：diff 是 normal 和 iLightDir 的点积，小于 0 的取 0
// 现在 diff 是 1，整个球一样亮

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    float diff = max(dot(normal, iLightDir), 0.0);
    // TODO 结束
    vec3 col = vec3(0.95, 0.55, 0.3) * diff;
    fragColor = vec4(col, 1.0);
}
