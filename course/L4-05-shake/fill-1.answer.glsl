// 填空 1：不停地乱晃
// 目标：取色点挪 shake = (sin(47 × iTime), sin(61 × iTime + 1.3)) × 0.02，整张图跟着乱晃
// 画面已经以中心为准放大到只取中间 90%，晃的时候边上不会露馅；现在 shake 是 0，不晃

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 st = (uv - 0.5) * 0.9 + 0.5;
    // TODO 开始
    vec2 shake = vec2(sin(iTime * 47.0), sin(iTime * 61.0 + 1.3)) * 0.02;
    // TODO 结束
    vec3 col = texture(iChannel0, st + shake).rgb;
    fragColor = vec4(col, 1.0);
}
