// 填空 2：越靠近地面晃得越厉害
// 目标：晃的强度 strength 在画面底部（uv.y = 0）是 1，往上平滑地降到 0，uv.y 到 0.6 以上就不晃；平滑的过渡用 smoothstep 做
// 现在 strength 处处是 1，整张画面晃得一样

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float strength = 1.0 - smoothstep(0.0, 0.6, uv.y);
    // TODO 结束
    float offset = 0.008 * strength * sin(uv.y * 60.0 - iTime * 6.0);
    vec3 col = texture(iChannel0, uv + vec2(offset, 0.0)).rgb;
    fragColor = vec4(col, 1.0);
}
