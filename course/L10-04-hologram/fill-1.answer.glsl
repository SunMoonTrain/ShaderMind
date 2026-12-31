// 填空 1：扫描线
// 目标：line 是 sin(pos.y * 60.0 - iTime * 5.0) 挪到 0 到 1：乘 0.5 加 0.5
// 现在 line 是 0.5，没有线

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    float line = 0.5 + 0.5 * sin(pos.y * 60.0 - iTime * 5.0);
    // TODO 结束
    float a = 0.1 + 0.5 * line;
    if (!gl_FrontFacing) a *= 0.3;
    fragColor = vec4(vec3(0.3, 0.9, 1.0), a);
}
