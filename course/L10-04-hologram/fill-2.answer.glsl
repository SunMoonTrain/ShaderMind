// 填空 2：发亮的棱边
// 目标：toEdge 是 uv 和 1 − uv 里小的那个；edge 按 toEdge 的 x、y 里小的那个，从 0 处的 1 降到 0.05 处的 0
// 现在 edge 是 0，只有淡淡的面

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    vec2 toEdge = min(uv, 1.0 - uv);
    float edge = smoothstep(0.05, 0.0, min(toEdge.x, toEdge.y));
    // TODO 结束
    float a = 0.1 + 0.8 * edge;
    if (!gl_FrontFacing) a *= 0.4;
    fragColor = vec4(vec3(0.5, 1.0, 0.75), a);
}
