float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdBox(p, vec2(0.6, 0.25) - 0.1) - 0.1;
    float ring = abs(d) - 0.015;
    float glow = exp(-12.0 * max(ring, 0.0));
    vec3 col = vec3(0.03, 0.02, 0.06) + vec3(1.0, 0.25, 0.6) * glow;
    col = mix(col, vec3(1.0), smoothstep(px, -px, ring));
    fragColor = vec4(col, 1.0);
}
