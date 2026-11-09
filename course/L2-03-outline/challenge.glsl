float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.6);
    float d2 = sdCircle(p, 0.35);
    vec3 col = vec3(0.10, 0.12, 0.18);
    col = mix(col, vec3(0.95, 0.75, 0.25), smoothstep(px, -px, d));
    col = mix(col, vec3(0.70, 0.40, 0.10), smoothstep(px, -px, abs(d + 0.03) - 0.03));
    col = mix(col, vec3(1.0), smoothstep(px, -px, abs(d2) - 0.02));
    fragColor = vec4(col, 1.0);
}
