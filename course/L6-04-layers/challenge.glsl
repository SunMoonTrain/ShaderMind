float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdBox(p, vec2(0.55, 0.75) - 0.08) - 0.08;
    float shape = smoothstep(px, -px, d);
    vec3 col = vec3(0.08, 0.09, 0.12);
    vec3 face = mix(vec3(0.20, 0.25, 0.40), vec3(0.35, 0.30, 0.55), (p.y + 0.75) / 1.5);
    col = mix(col, face, shape);
    float pos = fract(iTime / 2.0) * 3.0 - 1.5;
    float band = smoothstep(0.12, 0.0, abs(p.x + 0.5 * p.y - pos));
    col += vec3(0.6) * band * shape;
    float pulse = 0.6 + 0.4 * sin(iTime * 3.0);
    col += vec3(1.0, 0.8, 0.3) * exp(-12.0 * max(d, 0.0)) * pulse * (1.0 - shape);
    col = mix(col, vec3(1.0, 0.85, 0.4), smoothstep(px, -px, abs(d) - 0.012));
    fragColor = vec4(col, 1.0);
}
