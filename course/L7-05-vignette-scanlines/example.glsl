// 示例：老电视的扫描线、暗角和亮带
// 单击 0.7 拖一拖，改四角暗得多厉害；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // iChannel0 代替屏幕：读出这一点原来的颜色
    vec3 col = texture(iChannel0, uv).rgb;

    // 扫描线：一行像素亮、一行暗
    col *= 0.8 + 0.2 * sin(fragCoord.y * 3.14159);

    // 暗角：离中心越远越暗
    float v = smoothstep(0.35, 0.75, length(uv - 0.5));
    col *= 1.0 - 0.7 * v;

    // 亮带：每 2 秒从上滚到下，加上去
    float y = 1.0 - fract(iTime / 2.0);
    col += 0.12 * smoothstep(0.08, 0.0, abs(uv.y - y));

    fragColor = vec4(col, 1.0);
}
