// 填空 3：离灯越远越暗
// 目标：衰减 fall = 1 / (1 + 10 × 到灯的距离²)，距离² 用 dot(light − uv, light − uv)；亮度是一点环境光 0.1 加上 0.9 × diff × fall
// 现在 fall 是 1，远处和灯底下一样亮

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 albedo = texture(iChannel0, uv).rgb;
    vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);
    vec2 light = 0.5 + 0.35 * vec2(cos(iTime), sin(iTime));
    vec3 l = normalize(vec3(light - uv, 0.3));
    float diff = max(dot(n, l), 0.0);
    // TODO 开始
    vec2 toLight = light - uv;
    float fall = 1.0 / (1.0 + 10.0 * dot(toLight, toLight));
    // TODO 结束
    fragColor = vec4(albedo * (0.1 + 0.9 * diff * fall), 1.0);
}
