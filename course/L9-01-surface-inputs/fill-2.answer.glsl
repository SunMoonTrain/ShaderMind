// 填空 2：法线当颜色
// 目标：normal 的三个分量在 −1 到 1 之间，先乘 0.5 再加 0.5，当颜色
// 现在整个球一个灰色

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    vec3 col = normal * 0.5 + 0.5;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
