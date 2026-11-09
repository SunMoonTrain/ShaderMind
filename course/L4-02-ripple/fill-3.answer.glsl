// 填空 3：越远越弱
// 目标：幅度在中心是 0.02，往外按 exp(−3 × d) 变小；波纹照样是 sin(40 × d − 4 × iTime)
// 现在幅度处处是 0.02，画面边上也晃得很厉害

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv - 0.5;
    float d = length(p);
    vec2 dir = p / max(d, 0.001);
    // TODO 开始
    float amount = 0.02 * exp(-d * 3.0) * sin(d * 40.0 - iTime * 4.0);
    // TODO 结束
    vec3 col = texture(iChannel0, uv + dir * amount).rgb;
    fragColor = vec4(col, 1.0);
}
