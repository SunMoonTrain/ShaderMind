// 填空 2：从中间长大的圆
// 目标：圆心在画面中心，半径 r 已经算好（每 2 秒从 0 长到 0.7）；圆里是砖墙（mask = 1），圆外是场景，边上 0.02 平滑过渡
// 现在 mask 是 0，只看得见场景

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = texture(iChannel1, uv * 2.0).rgb;
    float r = 0.7 * fract(iTime / 2.0);
    // TODO 开始
    float mask = smoothstep(r + 0.02, r - 0.02, length(uv - 0.5));
    // TODO 结束
    vec3 col = mix(a, b, mask);
    fragColor = vec4(col, 1.0);
}
