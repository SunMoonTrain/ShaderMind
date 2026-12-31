// 填空 2：加环境光
// 目标：light 在暗面是 0.2，最亮的地方是 1：0.2 加上 0.8 乘 diff
// 现在暗面是死黑的

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    // TODO 开始
    float light = 0.2 + 0.8 * diff;
    // TODO 结束
    vec3 col = vec3(0.4, 0.7, 0.45) * light;
    fragColor = vec4(col, 1.0);
}
