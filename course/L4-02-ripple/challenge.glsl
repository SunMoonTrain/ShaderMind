void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv - 0.5;
    float d = length(p);
    vec2 dir = p / max(d, 0.001);
    float t = fract(iTime / 2.0);
    float r = 0.6 * t;
    float amount = 0.04 * (1.0 - t) * exp(-abs(d - r) * 30.0);
    vec3 col = texture(iChannel0, uv + dir * amount).rgb;
    fragColor = vec4(col, 1.0);
}
