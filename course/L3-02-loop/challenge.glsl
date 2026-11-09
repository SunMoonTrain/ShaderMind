float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    vec3 dim = vec3(0.25, 0.27, 0.32);
    vec3 lit = vec3(0.40, 0.80, 1.00);
    float t0 = fract(iTime / 1.2);
    float t1 = fract(iTime / 1.2 - 1.0 / 3.0);
    float t2 = fract(iTime / 1.2 - 2.0 / 3.0);
    vec3 col = vec3(0.08, 0.09, 0.12);
    col = mix(col, mix(dim, lit, 1.0 - t0), smoothstep(px, -px, sdCircle(p - vec2(-0.4, 0.0), 0.1)));
    col = mix(col, mix(dim, lit, 1.0 - t1), smoothstep(px, -px, sdCircle(p, 0.1)));
    col = mix(col, mix(dim, lit, 1.0 - t2), smoothstep(px, -px, sdCircle(p - vec2(0.4, 0.0), 0.1)));
    fragColor = vec4(col, 1.0);
}
