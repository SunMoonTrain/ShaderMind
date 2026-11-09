float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec4 s = texture(iChannel0, uv);
    vec2 w = 3.0 / iResolution.xy;
    vec2 d = w * 0.7071;
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    around = max(around, max(max(alphaAt(uv + d), alphaAt(uv - d)),
                             max(alphaAt(uv + vec2(d.x, -d.y)), alphaAt(uv + vec2(-d.x, d.y)))));
    float pulse = 0.6 + 0.4 * sin(iTime * 3.0);
    vec3 col = mix(vec3(1.0, 0.85, 0.2), s.rgb, s.a);
    fragColor = vec4(col, max(s.a, around * pulse));
}
