// 填空 1：四周有没有精灵
// 目标：around 是往上、下、左、右各挪开 w 的四个点上，精灵透明度最大的那个（四个点都用 alphaAt 读）
// 现在 around 是 0；下面把 around 画成白色、精灵本身画成灰色，填对了会看到灰色的鱼外面一圈白边

// 精灵在 uv 处的透明度
float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 w = 3.0 / iResolution.xy;   // 描边宽 3 个像素，换成 uv 里的长度
    float a = alphaAt(uv);
    // TODO 开始
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    // TODO 结束
    fragColor = vec4(mix(vec3(1.0), vec3(0.4), a), max(a, around));
}
