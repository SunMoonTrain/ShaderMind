// 填空 3：斜着也看
// 目标：只看上下左右，尖角外面的描边会缺一块；再看斜着的四个点（x、y 各挪 d = w * 0.7071，离得也是 w），around 取八个点里最大的
// 现在 around 只看了上下左右

// 精灵在 uv 处的透明度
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
    // TODO 开始
    around = max(around, max(max(alphaAt(uv + d), alphaAt(uv - d)),
                             max(alphaAt(uv + vec2(d.x, -d.y)), alphaAt(uv + vec2(-d.x, d.y)))));
    // TODO 结束
    vec3 outlineColor = vec3(1.0, 0.85, 0.2);
    fragColor = vec4(mix(outlineColor, s.rgb, s.a), max(s.a, around));
}
