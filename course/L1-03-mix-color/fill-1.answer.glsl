// 填空 1：横向的两色渐变
// 目标：最左边是 warm，最右边是 cool，中间按 uv.x 均匀过渡

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 warm = vec3(0.95, 0.45, 0.20);
    vec3 cool = vec3(0.20, 0.45, 0.95);
    // TODO 开始
    vec3 col = mix(warm, cool, uv.x);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
