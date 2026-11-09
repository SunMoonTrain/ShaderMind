// 填空 2：让波纹往外走
// 目标：推多少 = 0.012 × sin(40 × d − 4 × iTime)，一圈圈的波纹随时间往外荡
// 现在少了时间那一项，波纹不动

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv - 0.5;
    float d = length(p);
    vec2 dir = p / max(d, 0.001);
    // TODO 开始
    float amount = 0.012 * sin(d * 40.0 - iTime * 4.0);
    // TODO 结束
    vec3 col = texture(iChannel0, uv + dir * amount).rgb;
    fragColor = vec4(col, 1.0);
}
