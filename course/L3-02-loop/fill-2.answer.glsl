// 填空 2：扩大并变淡的波纹
// 目标：每 1 秒一轮，t 从 0 走到 1：波纹的半径从 0 长到 0.8，亮度从 1 降到 0（长到最大时正好消失）
// 现在半径固定是 0.4、亮度固定是 1，波纹不动

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float t = fract(iTime);
    // TODO 开始
    float r = 0.8 * t;
    float fade = 1.0 - t;
    // TODO 结束
    float ring = smoothstep(px, -px, abs(length(p) - r) - 0.02);
    vec3 col = vec3(0.02, 0.05, 0.04) + vec3(0.3, 1.0, 0.5) * ring * fade;
    fragColor = vec4(col, 1.0);
}
