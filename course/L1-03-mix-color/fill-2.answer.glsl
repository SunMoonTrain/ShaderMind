// 填空 2：竖向的两色渐变
// 目标：最底下是沙色 bottom，最上面是天蓝 top，中间按 uv.y 均匀过渡

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 bottom = vec3(0.95, 0.85, 0.60);
    vec3 top = vec3(0.30, 0.60, 0.90);
    // TODO 开始
    vec3 col = mix(bottom, top, uv.y);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
