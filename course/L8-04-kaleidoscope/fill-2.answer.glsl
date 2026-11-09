// 填空 2：按角度折成六份
// 目标：r、a 是 p 的极坐标（a 是弧度，−π 到 π）；把 a 折进第一份：一份是 6.28318 / 6.0，用 mod，每一份都照着第一份
// 现在 a 没折，画面是原样（只是先换成极坐标再换回来）

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float r = length(p);
    float a = atan(p.y, p.x);
    // TODO 开始
    a = mod(a, 6.28318 / 6.0);
    // TODO 结束
    vec2 q = r * vec2(cos(a), sin(a));
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
