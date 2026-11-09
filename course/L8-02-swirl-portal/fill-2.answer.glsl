// 填空 2：漩涡
// 目标：越靠近中心转得越多：转的角度是 2.5 × (1 − r)，r 是到中心的距离；用文件开头的 rotate 转 p，得到读场景用的 q
// 现在 q 就是 p，没有转

// 公共函数库里的旋转（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float r = length(p);
    // TODO 开始
    vec2 q = rotate(p, 2.5 * (1.0 - r));
    // TODO 结束
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
