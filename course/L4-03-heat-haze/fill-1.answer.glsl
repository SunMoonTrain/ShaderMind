// 填空 1：往上飘的波浪线
// 目标：取色点只左右挪，挪多少 = 0.008 × sin(60 × uv.y − 6 × iTime)：竖直的楼边变成波浪线，一层层往上飘
// 现在 offset 是 0，画面不晃

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float offset = 0.008 * sin(uv.y * 60.0 - iTime * 6.0);
    // TODO 结束
    vec3 col = texture(iChannel0, uv + vec2(offset, 0.0)).rgb;
    fragColor = vec4(col, 1.0);
}
