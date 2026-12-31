// 填空 1：越靠近轮廓越亮
// 目标：rim 是 1 减去 normal 和 view 的点积（点积小于 0 取 0），再取 2 次方
// 现在 rim 是 0，什么也看不见

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    // TODO 开始
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 2.0);
    // TODO 结束
    fragColor = vec4(vec3(rim), 1.0);
}
