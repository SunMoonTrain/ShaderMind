// 填空 2：会动的灯
// 目标：灯在 light（绕画面中心转），比墙面高 0.3；从这一点指向灯的方向 l：x、y 是 light − uv，z 是 0.3，再 normalize
// 现在 l 固定是左上方，灯动了光也不跟着动

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 albedo = texture(iChannel0, uv).rgb;
    vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
    vec2 light = 0.5 + 0.35 * vec2(cos(iTime), sin(iTime));
    // TODO 开始
    vec3 l = normalize(vec3(light - uv, 0.3));
    // TODO 结束
    float diff = max(dot(n, l), 0.0);
    fragColor = vec4(albedo * (0.25 + 0.75 * diff), 1.0);
}
