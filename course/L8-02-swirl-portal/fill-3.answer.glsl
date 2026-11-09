// 填空 3：门的边
// 目标：门是半径 0.7 的圆：inside 在门里是 1、门外是 0，边上两个像素过渡（照 smoothstep(px, -px, 距离) 写，距离是 r − 0.7）；门边一圈紫光 glow = exp(-20.0 × |r − 0.7|)
// 现在 inside 是 1、glow 是 0：整块都看得见，没有门边

// 公共函数库里的旋转（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float r = length(p);
    vec2 q = rotate(p, 2.5 * (1.0 - r) + iTime);
    vec3 col = texture(iChannel0, q * 0.5 + 0.5).rgb;
    // TODO 开始
    float inside = smoothstep(px, -px, r - 0.7);
    float glow = exp(-20.0 * abs(r - 0.7));
    // TODO 结束
    col = mix(col, vec3(0.7, 0.3, 1.0), glow);
    fragColor = vec4(col, max(inside, glow));
}
