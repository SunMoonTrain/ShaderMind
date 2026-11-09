// 示例：描边
// 单击 0.03 拖一拖改线宽；把 abs(d) 换成 abs(d - 0.03) 看看线跑到哪里；这里随便改，不会保存

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);

    float d = sdCircle(p, 0.5);

    // 离边不超过 0.03 的地方：一条宽 0.06 的线
    float line = smoothstep(px, -px, abs(d) - 0.03);

    vec3 col = mix(vec3(0.08, 0.10, 0.15), vec3(1.0, 0.85, 0.40), line);
    fragColor = vec4(col, 1.0);
}
