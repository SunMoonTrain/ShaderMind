// 示例：表面的朝向
// 左键拖着转；单击 8.0 拖一拖，改横纹的疏密；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // 法线从 −1 到 1 挪到 0 到 1，当颜色
    vec3 col = normal * 0.5 + 0.5;

    // 沿高度每隔 1/8 一条横纹
    float band = step(0.5, fract(pos.y * 8.0));
    col *= mix(0.7, 1.0, band);

    fragColor = vec4(col, 1.0);
}
