// 示例：法线贴图打光
// 单击 0.3 拖一拖，改灯离墙多高；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // iChannel0 是墙的颜色，iChannel1 是法线贴图：0 到 1 换回 −1 到 1
    vec3 albedo = texture(iChannel0, uv).rgb;
    vec3 n = normalize(texture(iChannel1, uv).rgb * 2.0 - 1.0);

    // 灯绕着画面中心转，比墙面高 0.3
    vec2 light = 0.5 + 0.35 * vec2(cos(iTime), sin(iTime));
    vec3 l = normalize(vec3(light - uv, 0.3));

    // 朝着灯就亮；离灯越远越暗
    float diff = max(dot(n, l), 0.0);
    vec2 toLight = light - uv;
    float fall = 1.0 / (1.0 + 10.0 * dot(toLight, toLight));

    fragColor = vec4(albedo * (0.1 + 0.9 * diff * fall), 1.0);
}
