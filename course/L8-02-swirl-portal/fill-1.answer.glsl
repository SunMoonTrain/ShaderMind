// 填空 1：转一个角度
// 目标：rot 把点 p 绕原点逆时针转 a 弧度：新的 x = cos(a)·p.x − sin(a)·p.y，新的 y = sin(a)·p.x + cos(a)·p.y。下面拿转过 0.5 的坐标去读场景
// 现在 rot 原样返回 p，场景没转

vec2 rot(vec2 p, float a) {
    // TODO 开始
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    // TODO 结束
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    vec2 q = rot(p, 0.5);
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
