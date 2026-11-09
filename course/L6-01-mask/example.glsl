// 示例：圆形转场
// 单击 3.0 拖一拖改一轮多久；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 底层是场景，上层是砖墙（铺成 2×2）
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = texture(iChannel1, uv * 2.0).rgb;

    // 圆的半径：每 3 秒从 0 长到 0.75 再缩回 0
    float r = 0.75 * (0.5 - 0.5 * cos(iTime * 6.2832 / 3.0));

    // 遮罩：圆里是 1（露出砖墙），圆外是 0（还是场景），边上平滑过渡
    float mask = smoothstep(r + 0.02, r - 0.02, length(uv - 0.5));

    vec3 col = mix(a, b, mask);
    fragColor = vec4(col, 1.0);
}
