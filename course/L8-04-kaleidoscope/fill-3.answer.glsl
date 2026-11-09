// 填空 3：对折去掉接缝
// 目标：a 已经折进第一份（0 到 6.28318 / 6.0）；在这一份里再对折：减掉一份的一半（3.14159 / 6.0）再取绝对值
// 现在只折没对折，每份的边上有一条接缝

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float r = length(p);
    float a = mod(atan(p.y, p.x), 6.28318 / 6.0);
    // TODO 开始
    a = abs(a - 3.14159 / 6.0);
    // TODO 结束
    vec2 q = r * vec2(cos(a), sin(a));
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
