// 示例：精灵描边
// 单击 3.0 拖一拖，改描边多宽（像素）；这里随便改，不会保存

// 精灵在 uv 处的透明度
float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec4 s = texture(iChannel0, uv);

    // 描边多宽：按像素给，换成 uv 里的长度；斜着的方向 x、y 各挪 0.7071 倍
    vec2 w = 3.0 / iResolution.xy;
    vec2 d = w * 0.7071;

    // 八个方向上精灵透明度最大的：精灵往四周「胖」了一圈
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    around = max(around, max(max(alphaAt(uv + d), alphaAt(uv - d)),
                             max(alphaAt(uv + vec2(d.x, -d.y)), alphaAt(uv + vec2(-d.x, d.y)))));

    // 描边垫在精灵下面：颜色按精灵的透明度混，透明度取大的
    vec3 outlineColor = vec3(1.0, 0.85, 0.2);
    vec3 col = mix(outlineColor, s.rgb, s.a);
    fragColor = vec4(col, max(s.a, around));
}
