// 填空 2：亮面分三段
// 目标：diff 乘 3，用 ceil 往上取整，再除以 3
// 现在没切，是慢慢变的

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    // TODO 开始
    float level = ceil(diff * 3.0) / 3.0;
    // TODO 结束
    vec3 col = mix(vec3(0.15, 0.3, 0.25), vec3(0.75, 0.95, 0.5), level);
    fragColor = vec4(col, 1.0);
}
