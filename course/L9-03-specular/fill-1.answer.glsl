// 填空 1：视线方向
// 目标：view 从这一点指向相机，长度是 1。下面拿它和法线的点积当亮度：正对着你的地方最亮，转到哪边都一样
// 现在 view 固定朝上，转动时亮的地方不跟着你

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    vec3 view = normalize(iCameraPos - pos);
    // TODO 结束
    float facing = max(dot(normal, view), 0.0);
    fragColor = vec4(vec3(facing), 1.0);
}
