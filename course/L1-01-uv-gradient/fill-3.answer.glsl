// 填空 3：沿对角线的渐变
// 目标：左下角黑、右上角白，沿对角线均匀变亮；左上角和右下角都是 0.5 的灰

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float v = (uv.x + uv.y) * 0.5;
    // TODO 结束
    fragColor = vec4(vec3(v), 1.0);
}
