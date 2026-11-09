// 示例：传送门
// 单击 2.5 拖一拖，改漩涡拧得多厉害；这里随便改，不会保存

// 公共函数库里的旋转（哈希的出处和许可见 course/THIRD-PARTY.md）
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float r = length(p);

    // 漩涡：越靠近中心转得越多，整个再随时间转
    vec2 q = rotate(p, 2.5 * (1.0 - r) + iTime);
    // 拿转过的坐标去读场景：p 是 -1 到 1，换成 0 到 1 的 uv
    vec3 col = texture(iChannel0, q * 0.5 + 0.5).rgb;

    // 门是半径 0.7 的圆，门边一圈紫光
    float inside = smoothstep(px, -px, r - 0.7);
    float glow = exp(-20.0 * abs(r - 0.7));
    col = mix(col, vec3(0.7, 0.3, 1.0), glow);
    fragColor = vec4(col, max(inside, glow));
}
