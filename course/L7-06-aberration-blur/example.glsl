// 示例：冲刺时的径向模糊和色差
// 单击 0.15 拖一拖，改冲得多猛；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // 离开中心的方向：中心是 0，越往外越长
    vec2 dir = uv - 0.5;

    // 一下一下地冲：强度随时间在 0 到 0.15 之间来回
    float strength = 0.15 * (0.5 + 0.5 * sin(iTime * 2.0));

    // 往中心取 8 个点平均；红、绿、蓝拉得不一样长，边上出彩边
    vec3 col = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        float t = float(i) / 8.0;
        col.r += texture(iChannel0, uv - dir * t * strength * 1.3).r;
        col.g += texture(iChannel0, uv - dir * t * strength).g;
        col.b += texture(iChannel0, uv - dir * t * strength * 0.7).b;
    }
    col /= 8.0;
    fragColor = vec4(col, 1.0);
}
