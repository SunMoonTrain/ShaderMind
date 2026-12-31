// 填空 3：半兰伯特
// 目标：点积先乘 0.5 再加 0.5，再平方
// 现在用的是普通的漫反射，背光的半边全黑

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float d = dot(normal, iLightDir);
    // TODO 开始
    float light = pow(d * 0.5 + 0.5, 2.0);
    // TODO 结束
    vec3 col = vec3(0.55, 0.6, 0.95) * light;
    fragColor = vec4(col, 1.0);
}
