// 填空 3：按 uv 画格子
// 目标：横着 16 格、竖着 8 格的棋盘：格子编号的 x 和 y 加起来，是偶数 v = 0，是奇数 v = 1
// 现在 v 是 0，整个球一个颜色

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec2 cell = floor(uv * vec2(16.0, 8.0));
    // TODO 开始
    float v = mod(cell.x + cell.y, 2.0);
    // TODO 结束
    vec3 col = mix(vec3(0.15, 0.25, 0.45), vec3(0.95, 0.85, 0.6), v);
    fragColor = vec4(col, 1.0);
}
