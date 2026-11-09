// 填空 1：填充的遮罩
// 目标：进度是 0.7，进度线在 x = edge；填充只出现在胶囊里、而且在进度线左边：胶囊的形状 × 进度线左边的遮罩（线两边各一个像素平滑过渡）
// 现在 fillMask 就是胶囊的形状，整根都填满了

// 公共函数库里的矩形距离场：锁定不能改，直接调用
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdBox(p, vec2(0.8, 0.12) - 0.12) - 0.12;
    float shape = smoothstep(px, -px, d);
    float edge = mix(-0.8, 0.8, 0.7);
    // TODO 开始
    float fillMask = shape * smoothstep(edge + px, edge - px, p.x);
    // TODO 结束
    vec3 fillColor = mix(vec3(0.10, 0.60, 1.00), vec3(0.40, 1.00, 0.60), (p.x + 0.8) / 1.6);
    float stripes = 0.5 + 0.5 * sin((p.x + p.y - iTime * 0.3) * 40.0);
    float band = smoothstep(0.1, 0.0, abs(p.x - 0.3 * p.y - (fract(iTime / 2.0) * 2.4 - 1.2)));
    float line = smoothstep(px, -px, abs(d) - 0.012);
    vec3 col = vec3(0.06, 0.07, 0.10);
    col = mix(col, vec3(0.12, 0.13, 0.18), shape);
    col = mix(col, fillColor, fillMask);
    col *= 1.0 - 0.15 * stripes * fillMask;
    col += vec3(0.5) * band * fillMask;
    col = mix(col, vec3(0.75, 0.80, 0.95), line);
    fragColor = vec4(col, 1.0);
}
