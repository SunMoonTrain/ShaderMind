float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv * 3.0;
    float h = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        h += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    vec3 col = vec3(0.05, 0.15, 0.40);
    col = mix(col, vec3(0.15, 0.40, 0.70), smoothstep(0.39, 0.41, h));
    col = mix(col, vec3(0.85, 0.80, 0.55), smoothstep(0.46, 0.48, h));
    col = mix(col, vec3(0.30, 0.60, 0.25), smoothstep(0.49, 0.51, h));
    col = mix(col, vec3(0.95, 0.95, 0.97), smoothstep(0.61, 0.63, h));
    fragColor = vec4(col, 1.0);
}
