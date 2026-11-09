// 示例：像素化
// 单击 8.0 拖一拖改方块的大小（按屏幕像素算）；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 每格多少个屏幕像素
    float size = 8.0;

    // 这一格的中心：按格子取整，加半格，再换成 0 到 1 的坐标
    vec2 cell = (floor(fragCoord / size) + 0.5) * size / iResolution.xy;

    // 一格里的像素都去同一个点取色
    vec3 col = texture(iChannel0, cell).rgb;
    fragColor = vec4(col, 1.0);
}
