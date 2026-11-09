void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float r = length(p);
    float a = atan(p.y, p.x) + iTime * 0.4;
    float seg = 6.28318 / 8.0;
    a = mod(a, seg);
    a = abs(a - seg / 2.0);
    vec2 q = r * vec2(cos(a), sin(a)) * 0.8;
    vec3 col = texture(iChannel0, q * 0.5 + 0.5).rgb * (1.0 - 0.3 * r);
    fragColor = vec4(col, 1.0);
}
