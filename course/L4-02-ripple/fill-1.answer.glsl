// 填空 1：往外推的方向
// 目标：取色点沿「离开画面中心的方向」推，波纹先不动；方向 = p 除以它的长度 d（d 小于 0.001 时按 0.001 算，防止除以 0）
// 现在 dir 是 0，取色点没动，画面是平的

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = uv - 0.5;
    float d = length(p);
    // TODO 开始
    vec2 dir = p / max(d, 0.001);
    // TODO 结束
    float amount = 0.012 * sin(d * 40.0);
    vec3 col = texture(iChannel0, uv + dir * amount).rgb;
    fragColor = vec4(col, 1.0);
}
