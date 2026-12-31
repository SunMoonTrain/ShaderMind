// 填空 1：从左右投一张
// 目标：side 用 p 的 z、y 当贴图坐标。下面朝左右的地方用 side，其余的地方用从前后投的 front
// 现在 side 也是按 x、y 投的，朝左右的地方图被拉成一条条

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 p = pos * 2.0;
    vec3 front = texture(iChannel0, p.xy).rgb;
    // TODO 开始
    vec3 side = texture(iChannel0, p.xy).rgb;
    // TODO 结束
    vec3 col = mix(front, side, step(abs(normal.z), abs(normal.x)));
    fragColor = vec4(col, 1.0);
}
