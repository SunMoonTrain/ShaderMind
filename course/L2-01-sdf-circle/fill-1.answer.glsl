// 填空 1：居中、按短边归一化的坐标
// 目标：画面正中间一个半径 0.5 的白色圆，背景黑
// 现在 p 是一个固定的点，整张图都在圆里面，全是白的

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // TODO 开始
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    // TODO 结束
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = length(p) - 0.5;
    float shape = smoothstep(px, -px, d);
    fragColor = vec4(vec3(shape), 1.0);
}
