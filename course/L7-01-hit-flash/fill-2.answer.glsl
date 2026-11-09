// 填空 2：往白色混
// 目标：flash 是闪白的程度（0 原样，1 全白）；颜色 col 往白色混：s.rgb 和白色按 flash 混。透明度在下面照原样输出 s.a
// 现在 col 就是 s.rgb，没有变白

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec4 s = texture(iChannel0, uv);
    float flash = 0.6;
    // TODO 开始
    vec3 col = mix(s.rgb, vec3(1.0), flash);
    // TODO 结束
    fragColor = vec4(col, s.a);
}
