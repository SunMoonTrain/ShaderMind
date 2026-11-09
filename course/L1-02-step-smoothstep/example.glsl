// 示例：smoothstep 做柔和的过渡
// 单击 0.3 或 0.7 拖一拖；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    // uv.x 在 0.3 以下是 0，0.7 以上是 1，中间平滑过渡
    float v = smoothstep(0.3, 0.7, uv.x);

    // 换成一刀切看看：把上一行换成下面这行
    // float v = step(0.5, uv.x);

    fragColor = vec4(vec3(v), 1.0);
}
