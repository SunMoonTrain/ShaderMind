// 示例：受击震屏
// 单击 0.03 拖一拖改震的幅度，单击 1.5 改两下之间隔多久；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 每 1.5 秒挨一下：刚挨的时候最猛，平方让它停得更快
    float t = fract(iTime / 1.5);
    float strength = (1.0 - t) * (1.0 - t);

    // x、y 各用一个快慢不同的 sin，晃得才乱
    vec2 shake = vec2(sin(iTime * 47.0), sin(iTime * 61.0 + 1.3)) * 0.03 * strength;

    // 先以中心为准只取中间 90%，晃的时候边上不露馅
    vec2 st = (uv - 0.5) * 0.9 + 0.5;

    vec3 col = texture(iChannel0, st + shake).rgb;
    fragColor = vec4(col, 1.0);
}
