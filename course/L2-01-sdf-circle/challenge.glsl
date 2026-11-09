float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = min(sdCircle(p - vec2(0.0, -0.3), 0.45), sdCircle(p - vec2(0.0, 0.4), 0.3));
    float shape = smoothstep(px, -px, d);
    vec3 col = mix(vec3(0.10, 0.15, 0.30), vec3(0.95, 0.95, 1.00), shape);
    fragColor = vec4(col, 1.0);
}
