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
    float radius = 0.7 * smoothstep(0.0, 0.5, fract(iTime / 2.0));
    vec2 q = rotate(p, 4.0 * (radius - r) + iTime * 1.5);
    vec3 col = texture(iChannel0, q * 0.5 + 0.5).rgb * smoothstep(0.0, 0.7, r);
    float inside = smoothstep(px, -px, r - radius);
    float glow = exp(-20.0 * abs(r - radius));
    col = mix(col, vec3(0.7, 0.3, 1.0), glow);
    fragColor = vec4(col, max(inside, glow));
}
