// 示例：霓虹圆环
// 单击 8.0 拖一拖改光晕的宽窄，单击颜色前面的小色块换颜色；这里随便改，不会保存

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);

    float d = sdCircle(p, 0.5);

    // 灯管：离圆边不超过 0.02 的一条细线，把它的距离当成「离灯管多远」
    float ring = abs(d) - 0.02;

    // 光晕：离灯管越远越暗；8.0 越大，光晕越窄
    float glow = exp(-8.0 * max(ring, 0.0));

    vec3 col = vec3(0.02, 0.03, 0.06);
    col += vec3(0.20, 0.70, 1.00) * glow;   // 光是加上去的
    fragColor = vec4(col, 1.0);
}
