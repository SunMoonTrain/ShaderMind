// 填空 3：柔和的两色分界
// 目标：左边一块纯 left，右边一块纯 right；分界在正中间，
// uv.x 从 0.45 到 0.55 之间用 smoothstep 柔和过渡

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 left = vec3(0.15, 0.55, 0.45);
    vec3 right = vec3(0.95, 0.85, 0.30);
    // TODO 开始
    vec3 col = mix(left, right, smoothstep(0.45, 0.55, uv.x));
    // TODO 结束
    fragColor = vec4(col, 1.0);
}
