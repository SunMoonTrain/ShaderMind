// 填空 1：角度
// 目标：a 是这一点在哪个方向，换成 0 到 1：atan(p.y, p.x) 得到 −π 到 π 的弧度，除以 6.28318 再取 fract；正右是 0，逆时针转一圈回到 1
// 现在 a 是 0；下面把 a 画成灰度，填对了会看到从正右开始、逆时针越来越亮的一圈

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float disc = smoothstep(px, -px, length(p) - 0.9);
    // TODO 开始
    float a = fract(atan(p.y, p.x) / 6.28318);
    // TODO 结束
    fragColor = vec4(vec3(a), disc);
}
