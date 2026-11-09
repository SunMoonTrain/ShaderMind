float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 cell = floor(uv * 12.0);
    vec2 local = fract(uv * 12.0);
    vec2 star = hash22(cell) * 0.6 + 0.2;
    float d = length(local - star);
    float shape = smoothstep(0.15, 0.0, d);
    float twinkle = 0.5 + 0.5 * sin(iTime * 3.0 + hash12(cell) * 6.2832);
    vec3 col = vec3(0.02, 0.03, 0.08) + vec3(1.0, 0.95, 0.8) * shape * twinkle;
    fragColor = vec4(col, 1.0);
}
