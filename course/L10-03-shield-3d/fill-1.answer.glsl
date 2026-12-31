// 填空 1：轮廓实，中间透
// 目标：a 是 0.08 加上 0.8 乘 rim
// 现在 a 是 1，是一个实心的球

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 n = gl_FrontFacing ? normal : -normal;
    float rim = pow(1.0 - max(dot(n, view), 0.0), 2.0);
    // TODO 开始
    float a = 0.08 + 0.8 * rim;
    // TODO 结束
    fragColor = vec4(vec3(0.35, 0.75, 1.0), a);
}
