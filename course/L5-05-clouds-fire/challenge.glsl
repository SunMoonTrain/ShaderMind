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

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * valueNoise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float n = fbm(vec2(uv.x * 4.0, uv.y * 3.0 - iTime * 1.5));
    float width = 0.02 + 0.25 * (1.0 - uv.y);
    float shape = 1.0 - smoothstep(0.0, width, abs(uv.x - 0.5));
    float flame = n * shape * (1.0 - uv.y) * 2.5;
    vec3 col = mix(vec3(0.0), vec3(0.6, 0.05, 0.0), smoothstep(0.1, 0.4, flame));
    col = mix(col, vec3(1.0, 0.45, 0.0), smoothstep(0.4, 0.7, flame));
    col = mix(col, vec3(1.0, 0.9, 0.4), smoothstep(0.7, 1.0, flame));
    fragColor = vec4(col, 1.0);
}
