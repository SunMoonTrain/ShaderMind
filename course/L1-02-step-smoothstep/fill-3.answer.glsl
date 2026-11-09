// 填空 3：一条竖着的白带
// 目标：uv.x 在 0.40 到 0.60 之间是白的，两边各用 0.05 宽的 smoothstep 过渡到黑
// （也就是 0.35 到 0.40 从黑变白，0.60 到 0.65 从白变黑）

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float band = smoothstep(0.35, 0.40, uv.x) - smoothstep(0.60, 0.65, uv.x);
    // TODO 结束
    fragColor = vec4(vec3(band), 1.0);
}
