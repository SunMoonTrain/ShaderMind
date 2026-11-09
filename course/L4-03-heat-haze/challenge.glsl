void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float column = 1.0 - smoothstep(0.0, 0.15, abs(uv.x - 0.83));
    float height = 1.0 - smoothstep(0.0, 0.8, uv.y);
    float wobble = sin(uv.y * 50.0 - iTime * 7.0) + 0.5 * sin(uv.y * 19.0 - iTime * 4.0);
    float offset = 0.015 * column * height * wobble;
    vec3 col = texture(iChannel0, uv + vec2(offset, 0.0)).rgb;
    fragColor = vec4(col, 1.0);
}
