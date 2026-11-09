// 示例：能量条
// 单击 0.7 拖一拖改填了多少；这里随便改，不会保存

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float amount = 0.7;   // 填了多少：0 到 1

    // 每一层的遮罩和颜色
    float d = sdBox(p, vec2(0.8, 0.12) - 0.12) - 0.12;                // 胶囊
    float shape = smoothstep(px, -px, d);
    float edge = mix(-0.8, 0.8, amount);                              // 进度线
    float fillMask = shape * smoothstep(edge + px, edge - px, p.x);   // 都要：胶囊里、进度线左边
    vec3 fillColor = mix(vec3(0.10, 0.60, 1.00), vec3(0.40, 1.00, 0.60), (p.x + 0.8) / 1.6);
    float stripes = 0.5 + 0.5 * sin((p.x + p.y - iTime * 0.3) * 40.0);
    float band = smoothstep(0.1, 0.0, abs(p.x - 0.3 * p.y - (fract(iTime / 2.0) * 2.4 - 1.2)));
    float line = smoothstep(px, -px, abs(d) - 0.012);

    // 从下往上叠
    vec3 col = vec3(0.06, 0.07, 0.10);                  // 背景
    col = mix(col, vec3(0.12, 0.13, 0.18), shape);      // 1. 槽
    col = mix(col, fillColor, fillMask);                // 2. 填充
    col *= 1.0 - 0.15 * stripes * fillMask;             // 3. 条纹：乘，压暗一点
    col += vec3(0.5) * band * fillMask;                 // 4. 流光：加
    col = mix(col, vec3(0.75, 0.80, 0.95), line);       // 5. 描边：最后盖上去
    fragColor = vec4(col, 1.0);
}
