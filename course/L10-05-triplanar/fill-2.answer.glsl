// 填空 2：三个权重
// 目标：w 是法线的绝对值取 4 次方，再除以三个分量的和
// 现在三个权重都是 1/3，看着是灰的

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // TODO 开始
    vec3 w = pow(abs(normal), vec3(4.0));
    w /= w.x + w.y + w.z;
    // TODO 结束
    fragColor = vec4(w, 1.0);
}
