// 填空 1：位置当颜色
// 目标：pos 的三个分量都在 −0.5 到 0.5 之间，加 0.5 挪到 0 到 1，当颜色
// 现在直接拿 pos 当颜色，小于 0 的地方全是黑的

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    vec3 col = pos + 0.5;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
