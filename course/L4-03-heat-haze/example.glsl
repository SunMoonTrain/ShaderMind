// 示例：地面上的热浪
// 单击 0.008 拖一拖改晃的幅度，单击 60.0 改波浪的疏密；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // 越靠近地面越强，0.6 以上不晃
    float strength = 1.0 - smoothstep(0.0, 0.6, uv.y);

    // 取色点左右摆：两层快慢、疏密不同的 sin 叠起来，一层层往上飘
    float wobble = sin(uv.y * 60.0 - iTime * 6.0) + 0.5 * sin(uv.y * 23.0 - iTime * 3.7);
    float offset = 0.008 * strength * wobble;

    vec3 col = texture(iChannel0, uv + vec2(offset, 0.0)).rgb;
    fragColor = vec4(col, 1.0);
}
