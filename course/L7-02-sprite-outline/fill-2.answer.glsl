// 填空 2：描边垫在精灵下面
// 目标：精灵盖在描边上面：颜色 col 在描边色 outlineColor 和精灵色 s.rgb 之间按精灵的透明度 s.a 混；透明度 a 取 s.a 和 around 里大的
// 现在 col 是精灵色、a 是精灵的透明度，看不到描边

// 精灵在 uv 处的透明度
float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec4 s = texture(iChannel0, uv);
    vec2 w = 3.0 / iResolution.xy;
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    vec3 outlineColor = vec3(1.0, 0.85, 0.2);
    // TODO 开始
    vec3 col = mix(outlineColor, s.rgb, s.a);
    float a = max(s.a, around);
    // TODO 结束
    fragColor = vec4(col, a);
}
