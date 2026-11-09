// 示例：万花筒
// 单击 6.0 拖一拖，改分成几份；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);

    // 极坐标；角度加上 iTime，整个慢慢转
    float r = length(p);
    float a = atan(p.y, p.x) + iTime * 0.3;

    // 按角度折成几份，每份里再对折：像几面镜子围成一圈
    float seg = 6.28318 / 6.0;
    a = mod(a, seg);
    a = abs(a - seg / 2.0);

    // 换回 x、y，去读屏幕
    vec2 q = r * vec2(cos(a), sin(a));
    fragColor = vec4(texture(iChannel0, q * 0.5 + 0.5).rgb, 1.0);
}
