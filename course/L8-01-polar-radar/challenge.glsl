float angle01(vec2 q) {
    return fract(atan(q.y, q.x) / 6.28318);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float r = length(p);
    float disc = smoothstep(px, -px, r - 0.9);
    float beam = fract(iTime / 2.0);
    float trail = exp(-6.0 * fract(beam - angle01(p)));
    float rings = smoothstep(3.0 * px, 0.0, abs(fract(r / 0.3 + 0.5) - 0.5) * 0.3);
    vec2 b1 = vec2(-0.15, 0.48);
    vec2 b2 = vec2(0.0, -0.65);
    float blips = smoothstep(0.05, 0.03, length(p - b1)) * exp(-3.0 * fract(beam - angle01(b1)))
                + smoothstep(0.05, 0.03, length(p - b2)) * exp(-3.0 * fract(beam - angle01(b2)));
    vec3 col = vec3(0.02, 0.12, 0.05) + vec3(0.1, 0.8, 0.3) * (0.7 * trail + 0.3 * rings) + vec3(0.6, 1.0, 0.6) * blips;
    fragColor = vec4(col, disc);
}
