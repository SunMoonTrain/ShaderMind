// 填空 2：翻过背面的法线
// 目标：正面 n 是 normal，背面 n 是 -normal
// 现在背面的边缘光全是 1，整个球糊成一片

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    // TODO 开始
    vec3 n = gl_FrontFacing ? normal : -normal;
    // TODO 结束
    float rim = pow(1.0 - max(dot(n, view), 0.0), 3.0);
    fragColor = vec4(vec3(0.5, 1.0, 0.7), 0.05 + 0.8 * rim);
}
