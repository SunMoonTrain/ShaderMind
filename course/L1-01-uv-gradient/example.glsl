// 示例：把 uv 直接当成颜色
// 单击下面的数字会弹出滑条，拖一拖看画面怎么变；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // fragCoord 是像素坐标，除以画布尺寸就变成 0 到 1
    vec2 uv = fragCoord / iResolution.xy;

    // 红 = 横向位置，绿 = 纵向位置，蓝是固定的
    vec3 col = vec3(uv.x, uv.y, 0.25);

    fragColor = vec4(col, 1.0);
}
