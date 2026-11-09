void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 st = (uv - 0.5) * 0.85 + 0.5;
    float t = fract(iTime / 1.2);
    float strength = (1.0 - t) * (1.0 - t);
    vec2 shake = vec2(sin(iTime * 53.0), sin(iTime * 37.0 + 2.0)) * 0.04 * strength;
    vec3 col = texture(iChannel0, st + shake).rgb;
    fragColor = vec4(col, 1.0);
}
