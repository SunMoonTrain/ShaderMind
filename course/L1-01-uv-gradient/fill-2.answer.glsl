// 填空 2：反过来的黑白渐变
// 目标：最左边白、最右边黑，中间均匀过渡；上下方向不变

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float v = 1.0 - uv.x;
    // TODO 结束
    fragColor = vec4(vec3(v), 1.0);
}
