// 填空 3：两个圆合起来
// 目标：左边圆心 (-0.35, 0.0)、半径 0.3，右边圆心 (0.35, 0.0)、半径 0.45，两个合成一个白色形状
// d1、d2 已经算好了；合起来就是每个点取离哪个圆更近

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d1 = length(p - vec2(-0.35, 0.0)) - 0.3;
    float d2 = length(p - vec2(0.35, 0.0)) - 0.45;
    // TODO 开始
    float d = min(d1, d2);
    // TODO 结束
    float shape = smoothstep(px, -px, d);
    fragColor = vec4(vec3(shape), 1.0);
}
