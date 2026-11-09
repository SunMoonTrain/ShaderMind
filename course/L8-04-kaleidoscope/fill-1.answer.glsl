// 填空 1：左右镜像
// 目标：左半边照着右半边：p.x 换成它的绝对值
// 现在 p 没变，画面是原样

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    // TODO 开始
    p.x = abs(p.x);
    // TODO 结束
    fragColor = vec4(texture(iChannel0, p * 0.5 + 0.5).rgb, 1.0);
}
