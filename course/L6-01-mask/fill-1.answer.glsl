// 填空 1：从左到右擦除
// 目标：progress 每 2 秒从 0 走到 1；擦除线在 x = progress，线左边是砖墙（mask = 1），右边还是场景（mask = 0），线两边各 0.05 平滑过渡
// 现在 mask 是 0，只看得见场景

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec3 a = texture(iChannel0, uv).rgb;
    vec3 b = texture(iChannel1, uv * 2.0).rgb;
    float progress = fract(iTime / 2.0);
    // TODO 开始
    float mask = smoothstep(progress + 0.05, progress - 0.05, uv.x);
    // TODO 结束
    vec3 col = mix(a, b, mask);
    fragColor = vec4(col, 1.0);
}
