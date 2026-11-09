// 填空 2：竖向的柔和过渡
// 目标：下面黑、上面白；uv.y 在 0.4 以下全黑，0.6 以上全白，中间用 smoothstep 平滑过渡

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float v = smoothstep(0.4, 0.6, uv.y);
    // TODO 结束
    fragColor = vec4(vec3(v), 1.0);
}
