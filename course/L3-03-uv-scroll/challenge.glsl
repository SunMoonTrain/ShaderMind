float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float coin = smoothstep(px, -px, sdCircle(p, 0.5));
    float pos = fract(iTime / 1.8) * 3.0 - 1.5;
    float band = smoothstep(0.12, 0.0, abs(p.x - p.y - pos));
    vec3 col = mix(vec3(0.10, 0.10, 0.14), vec3(0.95, 0.70, 0.20), coin);
    col += vec3(0.8, 0.75, 0.6) * band * coin;
    fragColor = vec4(col, 1.0);
}
