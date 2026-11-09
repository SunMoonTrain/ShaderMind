float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float ring = abs(sdCircle(p, 0.5)) - 0.04;
    float shape = smoothstep(px, -px, ring);
    float glow = exp(-10.0 * max(ring, 0.0));
    vec3 col = mix(vec3(1.0, 0.5, 0.1), vec3(1.0, 0.95, 0.7), shape);
    float a = max(shape, glow * 0.8);
    a *= 0.75 + 0.25 * sin(iTime * 4.0);
    fragColor = vec4(col, a);
}
