void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 dir = uv - 0.5;
    float k = 0.5 + 0.5 * sin(iTime * 2.0);
    vec3 col = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        float t = float(i) / 8.0;
        col.r += texture(iChannel0, uv - dir * t * 0.16 * k).r;
        col.g += texture(iChannel0, uv - dir * t * 0.12 * k).g;
        col.b += texture(iChannel0, uv - dir * t * 0.08 * k).b;
    }
    col /= 8.0;
    fragColor = vec4(col, 1.0);
}
