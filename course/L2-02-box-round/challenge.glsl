float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float button = sdBox(p, vec2(0.7, 0.28) - 0.1) - 0.1;
    float icon = sdCircle(p - vec2(-0.42, 0.0), 0.14);
    vec3 col = mix(vec3(0.93, 0.94, 0.96), vec3(0.25, 0.55, 0.95), smoothstep(px, -px, button));
    col = mix(col, vec3(1.0), smoothstep(px, -px, icon));
    fragColor = vec4(col, 1.0);
}
