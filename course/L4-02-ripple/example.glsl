// 示例：水波
// 单击 0.012 拖一拖改波纹的强弱，单击 40.0 改波纹的疏密；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 从画面中心指向这个像素：方向是 p 除以它的长度（太近时防止除以 0）
    vec2 p = uv - 0.5;
    float d = length(p);
    vec2 dir = p / max(d, 0.001);

    // 推多少：一圈正一圈负，随时间往外走（第 3 级的波）
    float amount = 0.012 * sin(d * 40.0 - iTime * 4.0);

    // 去推过的地方取色
    vec3 col = texture(iChannel0, uv + dir * amount).rgb;
    fragColor = vec4(col, 1.0);
}
