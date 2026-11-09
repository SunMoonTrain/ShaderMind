// 示例：夕阳滤镜
// 单击 0.6 拖一拖改夕阳的浓淡；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 base = texture(iChannel0, uv).rgb;

    // 上面那层：从下到上的橙色渐变
    vec3 sunset = mix(vec3(1.0, 0.75, 0.45), vec3(0.95, 0.35, 0.15), uv.y);

    // 叠加：底层暗的地方按乘、亮的地方按滤色，对比变强，并染上橙色
    vec3 overlay = mix(2.0 * base * sunset, 1.0 - 2.0 * (1.0 - base) * (1.0 - sunset), step(0.5, base));

    // 强度：0 是原图，1 是全力
    vec3 col = mix(base, overlay, 0.6);
    fragColor = vec4(col, 1.0);
}
