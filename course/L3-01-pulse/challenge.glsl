float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.2);
    float k = 8.0 + 4.0 * sin(iTime * 3.1416);
    float glow = exp(-k * max(d, 0.0));
    vec3 col = vec3(0.05, 0.04, 0.08) + vec3(1.0, 0.6, 0.2) * glow;
    fragColor = vec4(col, 1.0);
}
