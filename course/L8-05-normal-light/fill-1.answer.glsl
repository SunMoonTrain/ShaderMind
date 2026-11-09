// 填空 1：读出法线
// 目标：法线贴图在 iChannel1，每个像素的 RGB 装着一个方向：读出来乘 2 减 1（0 到 1 换回 −1 到 1），再 normalize；下面用它算左上方来的光
// 现在 n 一律朝外（0, 0, 1），整面墙一样亮，看不出凹凸

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 albedo = texture(iChannel0, uv).rgb;
    // TODO 开始
    vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
    // TODO 结束
    vec3 l = normalize(vec3(-0.5, 0.5, 0.7));   // 光从左上方照过来
    float diff = max(dot(n, l), 0.0);
    fragColor = vec4(albedo * (0.25 + 0.75 * diff), 1.0);
}
