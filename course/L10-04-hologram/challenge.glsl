void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float line = 0.5 + 0.5 * sin(pos.y * 60.0 - iTime * 5.0);
    vec2 toEdge = min(uv, 1.0 - uv);
    float edge = smoothstep(0.04, 0.0, min(toEdge.x, toEdge.y));
    float bandY = fract(iTime * 0.4) * 1.4 - 0.7;
    float band = exp(-25.0 * abs(pos.y - bandY));
    float flicker = 0.85 + 0.15 * sin(iTime * 23.0);
    vec3 col = mix(vec3(0.25, 0.75, 1.0), vec3(0.9, 1.0, 1.0), max(edge, band));
    float a = (0.05 + 0.2 * line + 0.7 * edge + 0.5 * band) * flicker;
    if (!gl_FrontFacing) a *= 0.35;
    fragColor = vec4(col, a);
}
