// 示例：全息方块
// 单击 90.0 拖一拖，改扫描线的疏密；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // 扫描线：按高度画，慢慢往上走
    float line = 0.5 + 0.5 * sin(pos.y * 90.0 - iTime * 5.0);

    // 棱边：离这一面的四条边有多近
    vec2 toEdge = min(uv, 1.0 - uv);
    float edge = smoothstep(0.03, 0.0, min(toEdge.x, toEdge.y));

    vec3 col = vec3(0.3, 0.85, 1.0);
    float a = 0.06 + 0.22 * line + 0.7 * edge;
    // 背面淡一点
    if (!gl_FrontFacing) a *= 0.35;
    fragColor = vec4(col, a);
}
