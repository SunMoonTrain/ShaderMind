void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 albedo = texture(iChannel0, uv).rgb;
    vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
    vec2 light = vec2(0.5 + 0.3 * cos(iTime * 0.8), 0.5 + 0.25 * sin(iTime * 1.6));
    vec3 l = normalize(vec3(light - uv, 0.25));
    float diff = max(dot(n, l), 0.0);
    vec2 toLight = light - uv;
    float fall = 1.0 / (1.0 + 12.0 * dot(toLight, toLight));
    float flicker = 0.85 + 0.15 * sin(iTime * 17.0);
    vec3 col = albedo * (vec3(0.06, 0.07, 0.12) + vec3(1.0, 0.75, 0.45) * diff * fall * flicker);
    fragColor = vec4(col, 1.0);
}
